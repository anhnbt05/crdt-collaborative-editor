import React, { useEffect, useState } from 'react';
import { Editor } from '@tiptap/react';
import { yUndoPluginKey } from 'y-prosemirror';

interface ToolbarProps {
  editor: Editor | null;
  historyOpen?: boolean;
  onToggleHistory?: () => void;
}

export default function Toolbar({ editor, historyOpen = false, onToggleHistory }: ToolbarProps) {
  const [, forceUpdate] = useState(0);

  // yUndoPlugin mutates its state in place, so force re-render on editor updates.
  useEffect(() => {
    if (!editor) return;
    const handler = () => forceUpdate(n => n + 1);
    editor.on('transaction', handler);
    return () => { editor.off('transaction', handler); };
  }, [editor]);

  if (!editor) return null;

  let canUndo = false;
  let canRedo = false;
  try {
    const pluginState = yUndoPluginKey.getState(editor.state) as
      | { undoManager?: { undoStack: unknown[]; redoStack: unknown[] } }
      | undefined;
    canUndo = (pluginState?.undoManager?.undoStack.length ?? 0) > 0;
    canRedo = (pluginState?.undoManager?.redoStack.length ?? 0) > 0;
  } catch {
    // Plugin not ready in first render; buttons stay disabled.
  }

  return (
    <div className="toolbar">
      <button
        onClick={() => editor.chain().focus().undo().run()}
        disabled={!canUndo}
        className="toolbar-btn"
        title="Hoàn tác (Ctrl+Z)"
      >
        ↶
      </button>
      <button
        onClick={() => editor.chain().focus().redo().run()}
        disabled={!canRedo}
        className="toolbar-btn"
        title="Làm lại (Ctrl+Y / Ctrl+Shift+Z)"
      >
        ↷
      </button>
      <div className="toolbar-separator" />
      <button
        onClick={onToggleHistory}
        className={`toolbar-btn ${historyOpen ? 'is-active' : ''}`}
        title="Lịch sử sửa chữa"
      >
        ⏮
      </button>
      <button
        onClick={() => editor.chain().focus().toggleBold().run()}
        className={`toolbar-btn ${editor.isActive('bold') ? 'is-active' : ''}`}
        title="In đậm (Ctrl+B)"
      >
        <strong>B</strong>
      </button>
      <button
        onClick={() => editor.chain().focus().toggleItalic().run()}
        className={`toolbar-btn ${editor.isActive('italic') ? 'is-active' : ''}`}
        title="In nghiêng (Ctrl+I)"
      >
        <em>I</em>
      </button>
      <div className="toolbar-separator" />
      <button
        onClick={() => editor.chain().focus().toggleBulletList().run()}
        className={`toolbar-btn ${editor.isActive('bulletList') ? 'is-active' : ''}`}
        title="Danh sách"
      >
        •≡
      </button>
      <button
        onClick={() => editor.chain().focus().toggleOrderedList().run()}
        className={`toolbar-btn ${editor.isActive('orderedList') ? 'is-active' : ''}`}
        title="Danh sách đánh số"
      >
        1.
      </button>
      <div className="toolbar-separator" />
      <button
        onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
        className={`toolbar-btn ${editor.isActive('heading', { level: 1 }) ? 'is-active' : ''}`}
        title="Tiêu đề 1"
      >
        H1
      </button>
      <button
        onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
        className={`toolbar-btn ${editor.isActive('heading', { level: 2 }) ? 'is-active' : ''}`}
        title="Tiêu đề 2"
      >
        H2
      </button>
    </div>
  );
}

