import type { NodeViewRenderer } from '@tiptap/core';
import { imageWidth, isDocumentImageSource, MAX_IMAGE_WIDTH } from '../../../../../shared/images';

export const imageView: NodeViewRenderer = ({ node, getPos, view }) => {
  const dom = document.createElement('figure');
  dom.className = 'document-image';
  const image = document.createElement('img');
  image.alt = node.attrs.alt || '';
  image.loading = 'lazy';
  if (isDocumentImageSource(node.attrs.src)) image.src = node.attrs.src;
  let width = imageWidth(node.attrs.width);
  if (width) image.width = width;

  const handle = document.createElement('button');
  handle.type = 'button';
  handle.className = 'image-resize';
  handle.title = 'Kéo hoặc dùng phím trái, phải để đổi kích thước ảnh';
  handle.setAttribute('aria-label', handle.title);
  dom.append(image, handle);

  const clamp = (value: number) => Math.round(Math.min(
    dom.parentElement?.clientWidth || MAX_IMAGE_WIDTH, MAX_IMAGE_WIDTH, Math.max(32, value),
  ));
  const commit = (next: number) => {
    const pos = getPos();
    if (typeof pos !== 'number' || view.isDestroyed || view.state.doc.nodeAt(pos) !== node) return;
    view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, width: next }));
  };
  // Preview locally and publish one undoable change when the pointer is released.
  let drag: { x: number; width: number } | null = null;
  handle.onpointerdown = event => {
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    drag = { x: event.clientX, width: image.clientWidth };
  };
  handle.onpointermove = event => {
    if (drag) image.width = clamp(drag.width + event.clientX - drag.x);
  };
  handle.onpointerup = event => {
    if (!drag) return;
    const next = clamp(drag.width + event.clientX - drag.x);
    drag = null;
    commit(next);
  };
  handle.onlostpointercapture = () => {
    if (!drag) return;
    drag = null;
    if (width) image.width = width;
    else image.removeAttribute('width');
  };
  handle.onkeydown = event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    commit(clamp(image.clientWidth + (event.key === 'ArrowLeft' ? -32 : 32)));
  };
  return {
    dom,
    stopEvent: event => event.target === handle,
    ignoreMutation: mutation => mutation.type !== 'selection',
    update(updated) {
      if (updated.type !== node.type || updated.attrs.src !== node.attrs.src) return false;
      node = updated;
      image.alt = node.attrs.alt || '';
      width = imageWidth(node.attrs.width);
      if (width) image.width = width;
      else image.removeAttribute('width');
      return true;
    },
  };
};
