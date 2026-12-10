import { Node } from '@tiptap/core';
import { isDocumentImageSource } from '../../../../../shared/images';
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
    return { src: { default: null }, alt: { default: '' } };
  },
  parseHTML() {
    return [{ tag: 'img[src]', getAttrs: (element) => isDocumentImageSource((element as HTMLElement).getAttribute('src')) ? {} : false }];
  },
  renderHTML({ HTMLAttributes }) {
    const src = isDocumentImageSource(HTMLAttributes.src) ? HTMLAttributes.src : '';
    return ['img', { src, alt: HTMLAttributes.alt || '', loading: 'lazy' }];
  },
  addProseMirrorPlugins() {
    return [createImagePastePlugin(this.type, this.options)];
  },
});
