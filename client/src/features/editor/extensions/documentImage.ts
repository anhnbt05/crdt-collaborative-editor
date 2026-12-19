import { Node } from '@tiptap/core';
import { imageAlignment, imageWidth, isDocumentImageSource } from '../../../../../shared/images';
import { imageView } from './imageView';
import { createImagePastePlugin, type ImagePasteOptions } from './imagePastePlugin';

export const DocumentImage = Node.create<ImagePasteOptions>({
  name: 'image',
  group: 'block',
  atom: true,
  draggable: true,
  addOptions() {
    return { upload: async () => { throw new Error('Chưa kết nối máy chủ.'); }, onError: () => {}, onUploading: () => {} };
  },
  addAttributes() {
    return {
      src: { default: null }, alt: { default: '' },
      width: { default: null, parseHTML: element => imageWidth(element.getAttribute('width')) },
    };
  },
  parseHTML() {
    return [{ tag: 'img[src]', getAttrs: (element) => isDocumentImageSource((element as HTMLElement).getAttribute('src')) ? {} : false }];
  },
  renderHTML({ node, HTMLAttributes }) {
    const src = isDocumentImageSource(HTMLAttributes.src) ? HTMLAttributes.src : '';
    return ['img', {
      src, alt: HTMLAttributes.alt || '', width: imageWidth(HTMLAttributes.width), loading: 'lazy',
      style: `text-align: ${imageAlignment(node.attrs.textAlign)}`,
    }];
  },
  addNodeView() {
    return imageView;
  },
  addProseMirrorPlugins() {
    return [createImagePastePlugin(this.type, this.options)];
  },
});
