import { useEffect, useState } from 'react';
import { Editor } from '@tiptap/react';

export interface EditorStats {
  words: number;
  characters: number;
}

function computeStats(editor: Editor | null): EditorStats {
  if (!editor) return { words: 0, characters: 0 };
  const text = editor.getText();
  const trimmed = text.trim();
  const words = trimmed ? trimmed.split(/\s+/).length : 0;
  return { words, characters: text.length };
}

export function useEditorStats(editor: Editor | null): EditorStats {
  const [stats, setStats] = useState<EditorStats>(() => computeStats(editor));

  useEffect(() => {
    if (!editor) {
      setStats({ words: 0, characters: 0 });
      return;
    }

    const update = () => setStats(computeStats(editor));
    update();
    editor.on('update', update);
    return () => {
      editor.off('update', update);
    };
  }, [editor]);

  return stats;
}
