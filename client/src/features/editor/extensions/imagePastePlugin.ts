import type { NodeType } from '@tiptap/pm/model';
import { Plugin, TextSelection, type EditorState } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import type { RelativePosition } from 'yjs';
import { absolutePositionToRelativePosition, relativePositionToAbsolutePosition, ySyncPluginKey } from 'y-prosemirror';
import { imageFileError } from '../../../shared/utils/imageFile';

export interface ImagePasteOptions {
  upload: (file: File, signal: AbortSignal) => Promise<string>;
  onError: (message: string | null) => void;
  onUploading: (uploading: boolean) => void;
}

interface PasteRange {
  from: RelativePosition;
  to: RelativePosition;
}

function clipboardImages(event: ClipboardEvent): File[] {
  return Array.from(event.clipboardData?.items ?? [])
    .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
    .map((item) => item.getAsFile())
    .filter((file): file is File => file !== null);
}

function validationError(files: File[]): string | null {
  for (const file of files) {
    const error = imageFileError(file);
    if (error === 'invalid_image') return 'Chỉ hỗ trợ ảnh PNG, JPEG, GIF hoặc WebP.';
    if (error === 'body_too_large') return 'Mỗi ảnh tối đa 5 MiB.';
  }
  return null;
}

function captureRange(state: EditorState): PasteRange | null {
  const sync = ySyncPluginKey.getState(state);
  if (!sync) return null;
  return {
    from: absolutePositionToRelativePosition(state.selection.from, sync.type, sync.binding.mapping),
    to: absolutePositionToRelativePosition(state.selection.to, sync.type, sync.binding.mapping),
  };
}

function insertImages(view: EditorView, imageType: NodeType, range: PasteRange, images: Array<{ src: string; alt: string }>) {
  const sync = ySyncPluginKey.getState(view.state);
  const from = relativePositionToAbsolutePosition(sync.doc, sync.type, range.from, sync.binding.mapping);
  const to = relativePositionToAbsolutePosition(sync.doc, sync.type, range.to, sync.binding.mapping);
  if (from === null || to === null) throw new Error('Vị trí dán đã thay đổi. Hãy dán ảnh lại.');
  const transaction = view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to));
  for (const image of images) transaction.replaceSelectionWith(imageType.create(image));
  view.dispatch(transaction.scrollIntoView());
}

/** Adapt clipboard events to uploads and CRDT-relative insertion without owning image rendering. */
export function createImagePastePlugin(imageType: NodeType, options: ImagePasteOptions): Plugin {
  const uploads = new Set<AbortController>();
  const { upload, onError, onUploading } = options;

  async function paste(view: EditorView, range: PasteRange, files: File[]) {
    const controller = new AbortController();
    uploads.add(controller);
    onError(null);
    onUploading(true);
    try {
      const images = [];
      for (const file of files) images.push({ src: await upload(file, controller.signal), alt: file.name });
      if (!controller.signal.aborted && !view.isDestroyed && view.editable) insertImages(view, imageType, range, images);
    } catch (error) {
      if (!controller.signal.aborted) onError(error instanceof Error ? error.message : 'Không dán được ảnh. Hãy thử lại.');
    } finally {
      uploads.delete(controller);
      if (!controller.signal.aborted) onUploading(uploads.size > 0);
    }
  }

  return new Plugin({
    view: () => ({
      destroy() {
        for (const controller of uploads) controller.abort();
        uploads.clear();
      },
    }),
    props: {
      handlePaste(view, event) {
        if (!view.editable) return false;
        const files = clipboardImages(event);
        if (!files.length) return false;
        event.preventDefault();
        const error = validationError(files);
        if (error) { onError(error); return true; }
        // Relative positions survive peer edits while the server stores the files.
        const range = captureRange(view.state);
        if (range) void paste(view, range, files);
        return true;
      },
    },
  });
}
