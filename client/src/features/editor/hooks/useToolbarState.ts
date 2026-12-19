import { useEditorState, type Editor } from '@tiptap/react';
import { NodeSelection } from '@tiptap/pm/state';
import { imageAlignment } from '../../../../../shared/images';
import { DEFAULT_FONT_SIZE } from '../extensions/fontSize';

type Alignment = 'left' | 'center' | 'right' | 'justify';

function getSelectedAlignment(editor: Editor): Alignment | null {
  const alignmentOf = (value: unknown): Alignment =>
    value === 'center' || value === 'right' || value === 'justify' ? value : 'left';
  const { doc, selection } = editor.state;
  if (selection.empty) return alignmentOf(selection.$from.parent.attrs.textAlign);

  const alignments = new Set<Alignment>();
  doc.nodesBetween(selection.from, selection.to, (node) => {
    if (node.type.name === 'image') {
      alignments.add(imageAlignment(node.attrs.textAlign));
    } else if (node.type.name === 'paragraph' || node.type.name === 'heading') {
      alignments.add(alignmentOf(node.attrs.textAlign));
    }
  });
  return alignments.size === 1 ? [...alignments][0] : null;
}

export function useToolbarState(editor: Editor | null) {
  return useEditorState({
    editor,
    selector: ({ editor }) => {
      if (!editor || editor.isDestroyed) return null;

      let canUndo = false;
      let canRedo = false;
      try {
        canUndo = editor.can().undo();
        canRedo = editor.can().redo();
      } catch {
        // Collaboration's undo plugin may not be ready during initialization.
      }

      const { selection } = editor.state;
      return {
        canUndo,
        canRedo,
        activeSize: Number(editor.getAttributes('fontSize').size) || DEFAULT_FONT_SIZE,
        activeAlignment: getSelectedAlignment(editor),
        bold: editor.isActive('bold'),
        italic: editor.isActive('italic'),
        heading1: editor.isActive('heading', { level: 1 }),
        heading2: editor.isActive('heading', { level: 2 }),
        bulletList: editor.isActive('bulletList'),
        orderedList: editor.isActive('orderedList'),
        imageSelected: selection instanceof NodeSelection && selection.node.type.name === 'image',
        inTable: editor.isActive('table'),
      };
    },
  });
}
