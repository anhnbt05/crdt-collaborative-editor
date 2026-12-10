import { useEffect, useState } from 'react';
import { Editor } from '@tiptap/react';

export interface OutlineHeading {
  id: string;
  level: 1 | 2;
  text: string;
  pos: number;
}

interface OutlineState {
  headings: OutlineHeading[];
  activeId: string | null;
}

function extractOutline(editor: Editor | null): OutlineState {
  if (!editor || editor.isDestroyed) {
    return { headings: [], activeId: null };
  }

  const headings: OutlineHeading[] = [];
  const cursorPos = editor.state.selection.from;
  let activeId: string | null = null;

  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'heading') {
      const level = node.attrs.level;
      if (level === 1 || level === 2) {
        const text = node.textContent.trim();
        const id = `heading-${pos}-${level}`;
        headings.push({
          id,
          level,
          text: text || `Tiêu đề ${level} trống`,
          pos,
        });
        if (pos <= cursorPos) {
          activeId = id;
        }
      }
      return false;
    }
    return true;
  });

  return { headings, activeId };
}

export function useDocumentOutline(editor: Editor | null): OutlineState {
  const [state, setState] = useState<OutlineState>(() => extractOutline(editor));

  useEffect(() => {
    if (!editor) {
      setState({ headings: [], activeId: null });
      return;
    }

    const sync = () => setState(extractOutline(editor));
    sync();

    editor.on('update', sync);
    editor.on('selectionUpdate', sync);
    return () => {
      editor.off('update', sync);
      editor.off('selectionUpdate', sync);
    };
  }, [editor]);

  return state;
}
