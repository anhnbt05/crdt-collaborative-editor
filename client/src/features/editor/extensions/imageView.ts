import type { NodeViewRenderer } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';
import { imageAlignment, imageWidth, isDocumentImageSource, MAX_IMAGE_WIDTH } from '../../../../../shared/images';

function availableWidth(parent: HTMLElement | null) {
  if (!parent) return MAX_IMAGE_WIDTH;
  const style = getComputedStyle(parent);
  const content = parent.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  return Math.min(MAX_IMAGE_WIDTH, content);
}

function clampWidth(value: number, limit: number) {
  return Math.round(Math.min(limit, Math.max(32, value)));
}

export const imageView: NodeViewRenderer = ({ node, getPos, view }) => {
  const dom = document.createElement('figure');
  dom.className = 'document-image';
  const image = document.createElement('img');
  image.loading = 'lazy';
  if (isDocumentImageSource(node.attrs.src)) image.src = node.attrs.src;

  function render() {
    dom.dataset.align = imageAlignment(node.attrs.textAlign);
    image.alt = node.attrs.alt || '';
    const width = imageWidth(node.attrs.width);
    if (width) image.width = width;
    else image.removeAttribute('width');
  }
  render();

  const handle = document.createElement('button');
  handle.type = 'button';
  handle.className = 'image-resize';
  handle.title = 'Kéo hoặc dùng phím trái, phải để đổi kích thước ảnh';
  handle.setAttribute('aria-label', handle.title);
  dom.append(image);
  if (view.editable) dom.append(handle);

  const commit = (next: number) => {
    const pos = getPos();
    if (!view.editable || typeof pos !== 'number' || view.isDestroyed || view.state.doc.nodeAt(pos) !== node) return;
    const { selection, tr } = view.state;
    tr.setNodeMarkup(pos, undefined, { ...node.attrs, width: next });
    if (selection instanceof NodeSelection && selection.from === pos) {
      tr.setSelection(NodeSelection.create(tr.doc, pos));
    }
    view.dispatch(tr);
  };
  // Preview locally and publish one undoable change when the pointer is released.
  let dragWidth: ((x: number) => number) | null = null;
  handle.onpointerdown = event => {
    if (!view.editable) return;
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    const start = event.clientX;
    const width = image.clientWidth;
    const limit = availableWidth(dom.parentElement);
    // Centered images grow on both sides. Right-aligned images have a left handle.
    const scale = { left: 1, center: 2, right: -1 }[imageAlignment(node.attrs.textAlign)];
    dragWidth = x => clampWidth(width + (x - start) * scale, limit);
  };
  handle.onpointermove = event => {
    if (dragWidth) image.width = dragWidth(event.clientX);
  };
  handle.onpointerup = event => {
    if (!dragWidth) return;
    const next = dragWidth(event.clientX);
    dragWidth = null;
    commit(next);
  };
  handle.onlostpointercapture = () => {
    if (!dragWidth) return;
    dragWidth = null;
    render();
  };
  handle.onkeydown = event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const delta = event.key === 'ArrowLeft' ? -32 : 32;
    commit(clampWidth(image.clientWidth + delta, availableWidth(dom.parentElement)));
  };
  return {
    dom,
    stopEvent: event => event.target === handle,
    ignoreMutation: mutation => mutation.type !== 'selection',
    update(updated) {
      if (updated.type !== node.type || updated.attrs.src !== node.attrs.src) return false;
      node = updated;
      render();
      return true;
    },
  };
};
