import { useEffect } from 'react';
import { useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCursor from '@tiptap/extension-collaboration-cursor';
import TextAlign from '@tiptap/extension-text-align';
import TableRow from '@tiptap/extension-table-row';
import TableHeader from '@tiptap/extension-table-header';
import TableCell from '@tiptap/extension-table-cell';
import type { HocuspocusProvider } from '@hocuspocus/provider';
import type * as Y from 'yjs';
import { FontSize } from '../extensions/fontSize';
import { PreserveTypingMarks } from '../extensions/preserveTypingMarks';
import { DocumentImage } from '../extensions/documentImage';
import { DocumentTable } from '../extensions/documentTable';
import { uploadDocumentImage } from '../infrastructure/uploadImage';

interface CollaborativeEditorOptions {
  editable?: boolean;
  docId: string;
  ydoc: Y.Doc | null;
  provider: HocuspocusProvider | null;
  userName: string;
  userColor: string;
  restoreGeneration: number | undefined;
  onImageError: (message: string | null) => void;
  onImageUploading: (uploading: boolean) => void;
}

/** Own the Tiptap adapter and presence lifecycle; rendering stays in the workspace. */
export function useCollaborativeEditor({ docId, editable = true, ydoc, provider, userName, userColor, restoreGeneration,
  onImageError, onImageUploading }: CollaborativeEditorOptions) {
  const editor = useEditor(
    {
      immediatelyRender: false,
      editable,
      extensions: [
        StarterKit.configure({
          // Tiptap history disabled: Collaboration extension supplies Yjs-based undo/redo.
          history: false,
        }),
        FontSize,
        PreserveTypingMarks,
        DocumentTable,
        TableRow,
        TableHeader,
        TableCell,
        DocumentImage.configure({
          upload: (file, signal) => uploadDocumentImage(docId, restoreGeneration, file, signal),
          onError: onImageError,
          onUploading: onImageUploading,
        }),
        TextAlign.configure({ types: ['paragraph', 'heading', 'image'] }),
        ...(ydoc
          ? [
              Collaboration.configure({
                document: ydoc,
              }),
            ]
          : []),
        ...(provider
          ? [
              CollaborationCursor.configure({
                provider,
                user: {
                  name: userName,
                  color: userColor,
                },
              }),
            ]
          : []),
      ],
      editorProps: {
        attributes: {
          class: 'tiptap-editor',
          role: 'textbox',
          'aria-label': 'Nội dung tài liệu',
          'aria-multiline': 'true',
          'aria-readonly': editable ? 'false' : 'true',
          'aria-placeholder': 'Bắt đầu viết nội dung của bạn…',
        },
      },
    },
    [ydoc, provider],
  );

  useEffect(() => {
    if (editor && !editor.isDestroyed && provider) {
      editor.commands.updateUser?.({ name: userName, color: userColor });
    }
  }, [editor, provider, userName, userColor]);

  return editor;
}
