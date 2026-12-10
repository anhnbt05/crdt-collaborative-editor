import { Node, mergeAttributes } from '@tiptap/core';
import { Plugin, TextSelection } from '@tiptap/pm/state';
import { absolutePositionToRelativePosition, relativePositionToAbsolutePosition, ySyncPluginKey } from 'y-prosemirror';
import { IMAGE_TYPES, MAX_IMAGE_BYTES, isDocumentImageSource } from '../../../shared/images';

interface ImageOptions {
  upload: (file: File, signal: AbortSignal) => Promise<string>;
  onError: (message: string | null) => void;
  onUploading: (uploading: boolean) => void;
}

export const DocumentImage = Node.create<ImageOptions>({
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
    return ['img', mergeAttributes({ src, alt: HTMLAttributes.alt || '', loading: 'lazy' })];
  },
  addProseMirrorPlugins() {
    const { upload, onError, onUploading } = this.options;
    const imageType = this.type;
    const uploads = new Set<AbortController>();
    return [new Plugin({
      view: () => ({ destroy() { for (const upload of uploads) upload.abort(); uploads.clear(); } }),
      props: {
        handlePaste(view, event) {
          const files = Array.from(event.clipboardData?.items ?? []).filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
            .map((item) => item.getAsFile()).filter((file): file is File => file !== null);
          if (!files.length) return false;
          event.preventDefault();
          if (files.some((file) => !(IMAGE_TYPES as readonly string[]).includes(file.type))) {
            onError('Chỉ hỗ trợ ảnh PNG, JPEG, GIF hoặc WebP.'); return true;
          }
          if (files.some((file) => file.size > MAX_IMAGE_BYTES)) { onError('Mỗi ảnh tối đa 5 MiB.'); return true; }
          // Keep the paste position attached to CRDT content while uploads and peer edits run.
          const sync = ySyncPluginKey.getState(view.state);
          if (!sync) return true;
          const from = absolutePositionToRelativePosition(view.state.selection.from, sync.type, sync.binding.mapping);
          const to = absolutePositionToRelativePosition(view.state.selection.to, sync.type, sync.binding.mapping);
          const controller = new AbortController();
          uploads.add(controller);
          onError(null);
          onUploading(true);
          void (async () => {
            const sources: string[] = [];
            for (const file of files) sources.push(await upload(file, controller.signal));
            if (controller.signal.aborted || view.isDestroyed) return;
            const current = ySyncPluginKey.getState(view.state);
            const start = relativePositionToAbsolutePosition(current.doc, current.type, from, current.binding.mapping);
            const end = relativePositionToAbsolutePosition(current.doc, current.type, to, current.binding.mapping);
            if (start === null || end === null) throw new Error('Vị trí dán đã thay đổi. Hãy dán ảnh lại.');
            const transaction = view.state.tr.setSelection(TextSelection.create(view.state.doc, start, end));
            transaction.replaceSelectionWith(imageType.create({ src: sources[0], alt: files[0].name }));
            for (let index = 1; index < sources.length; index += 1) transaction.replaceSelectionWith(imageType.create({ src: sources[index], alt: files[index].name }));
            view.dispatch(transaction.scrollIntoView());
          })().catch((error: unknown) => {
            if (!controller.signal.aborted) onError(error instanceof Error ? error.message : 'Không dán được ảnh. Hãy thử lại.');
          }).finally(() => {
            uploads.delete(controller);
            if (!controller.signal.aborted) onUploading(uploads.size > 0);
          });
          return true;
        },
      },
    })];
  },
});
