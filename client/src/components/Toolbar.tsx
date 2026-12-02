import React, { useEffect, useState } from 'react';
import { Editor } from '@tiptap/react';
import { yUndoPluginKey } from 'y-prosemirror';
import {
  Bold,
  Download,
  Heading1,
  Heading2,
  History,
  Italic,
  List,
  ListOrdered,
  ListTree,
  Redo2,
  Undo2,
} from 'lucide-react';
import FontPicker from './FontPicker';

interface ToolbarProps {
  editor: Editor | null;
  outlineOpen?: boolean;
  onToggleOutline?: () => void;
  historyOpen?: boolean;
  onToggleHistory?: () => void;
  onExportMarkdown?: () => void;
}

export default function Toolbar({
  editor,
  outlineOpen = false,
  onToggleOutline,
  historyOpen = false,
  onToggleHistory,
  onExportMarkdown,
}: ToolbarProps) {
  const [, forceUpdate] = useState(0);

  // yUndoPlugin mutates its state in place, so force re-render on editor updates.
  useEffect(() => {
    if (!editor) return;
    const handler = () => forceUpdate((n) => n + 1);
    editor.on('transaction', handler);
    return () => {
      editor.off('transaction', handler);
    };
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

  const keepEditorFocus = (e: React.MouseEvent) => {
    e.preventDefault();
  };

  return (
    <div className="toolbar" role="toolbar" aria-label="Công cụ định dạng văn bản">
      <div className="toolbar-group">
        <button type="button" className="toolbar-btn" onClick={onExportMarkdown} title="Tải Markdown" aria-label="Tải Markdown">
          <Download size={15} strokeWidth={1.9} />
          <span className="toolbar-label">Markdown</span>
        </button>
        <button
          type="button"
          onClick={onToggleOutline}
          className={`toolbar-btn ${outlineOpen ? 'is-active' : ''}`}
          title="Mục lục tài liệu"
          aria-label="Mục lục tài liệu"
          aria-pressed={outlineOpen}
        >
          <ListTree size={15} strokeWidth={1.9} />
          <span className="toolbar-label">Mục lục</span>
        </button>

        <div className="toolbar-separator" />

        <button
          type="button"
          onClick={() => editor.chain().focus().undo().run()}
          disabled={!canUndo}
          className="toolbar-btn"
          title="Hoàn tác (Ctrl+Z)"
          aria-label="Hoàn tác"
        >
          <Undo2 size={15} strokeWidth={1.9} />
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().redo().run()}
          disabled={!canRedo}
          className="toolbar-btn"
          title="Làm lại (Ctrl+Y / Ctrl+Shift+Z)"
          aria-label="Làm lại"
        >
          <Redo2 size={15} strokeWidth={1.9} />
        </button>

        <div className="toolbar-separator" />

        <FontPicker />

        <div className="toolbar-separator" />

        <button
          type="button"
          onMouseDown={keepEditorFocus}
          onClick={() => editor.chain().focus().toggleBold().run()}
          className={`toolbar-btn ${editor.isActive('bold') ? 'is-active' : ''}`}
          title="In đậm (Ctrl+B)"
          aria-label="In đậm"
          aria-pressed={editor.isActive('bold')}
        >
          <Bold size={15} strokeWidth={2.2} />
        </button>
        <button
          type="button"
          onMouseDown={keepEditorFocus}
          onClick={() => editor.chain().focus().toggleItalic().run()}
          className={`toolbar-btn ${editor.isActive('italic') ? 'is-active' : ''}`}
          title="In nghiêng (Ctrl+I)"
          aria-label="In nghiêng"
          aria-pressed={editor.isActive('italic')}
        >
          <Italic size={15} strokeWidth={1.9} />
        </button>

        <div className="toolbar-separator" />

        <button
          type="button"
          onMouseDown={keepEditorFocus}
          onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
          className={`toolbar-btn ${editor.isActive('heading', { level: 1 }) ? 'is-active' : ''}`}
          title="Tiêu đề 1"
          aria-label="Tiêu đề 1"
          aria-pressed={editor.isActive('heading', { level: 1 })}
        >
          <Heading1 size={16} strokeWidth={1.9} />
        </button>
        <button
          type="button"
          onMouseDown={keepEditorFocus}
          onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
          className={`toolbar-btn ${editor.isActive('heading', { level: 2 }) ? 'is-active' : ''}`}
          title="Tiêu đề 2"
          aria-label="Tiêu đề 2"
          aria-pressed={editor.isActive('heading', { level: 2 })}
        >
          <Heading2 size={16} strokeWidth={1.9} />
        </button>

        <div className="toolbar-separator" />

        <button
          type="button"
          onMouseDown={keepEditorFocus}
          onClick={() => editor.chain().focus().toggleBulletList().run()}
          className={`toolbar-btn ${editor.isActive('bulletList') ? 'is-active' : ''}`}
          title="Danh sách"
          aria-label="Danh sách"
          aria-pressed={editor.isActive('bulletList')}
        >
          <List size={15} strokeWidth={1.9} />
        </button>
        <button
          type="button"
          onMouseDown={keepEditorFocus}
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
          className={`toolbar-btn ${editor.isActive('orderedList') ? 'is-active' : ''}`}
          title="Danh sách đánh số"
          aria-label="Danh sách đánh số"
          aria-pressed={editor.isActive('orderedList')}
        >
          <ListOrdered size={15} strokeWidth={1.9} />
        </button>
      </div>

      <div className="toolbar-group">
        <button
          type="button"
          onClick={onToggleHistory}
          className={`toolbar-btn ${historyOpen ? 'is-active' : ''}`}
          title="Lịch sử phiên bản"
          aria-label="Lịch sử phiên bản"
          aria-pressed={historyOpen}
        >
          <History size={14} strokeWidth={1.9} />
          <span className="toolbar-label">Lịch sử</span>
        </button>
      </div>
    </div>
  );
}
