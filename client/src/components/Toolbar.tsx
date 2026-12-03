import React, { useEffect, useState } from 'react';
import { Editor } from '@tiptap/react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Download,
  Heading1,
  Heading2,
  History,
  Italic,
  List,
  ListOrdered,
  ListTree,
  Minus,
  Plus,
  Redo2,
  Undo2,
} from 'lucide-react';
import FontPicker from './FontPicker';
import { DEFAULT_FONT_SIZE, MAX_FONT_SIZE, MIN_FONT_SIZE } from '../extensions/fontSize';
import { EditorFontId } from '../document/fonts';

const ALIGNMENT_OPTIONS = [
  { value: 'left', label: 'Căn trái', icon: AlignLeft },
  { value: 'center', label: 'Căn giữa', icon: AlignCenter },
  { value: 'right', label: 'Căn phải', icon: AlignRight },
  { value: 'justify', label: 'Căn đều hai bên', icon: AlignJustify },
] as const;

type Alignment = typeof ALIGNMENT_OPTIONS[number]['value'];

function getSelectedAlignment(editor: Editor): Alignment | null {
  const alignmentOf = (value: unknown): Alignment =>
    ALIGNMENT_OPTIONS.find((option) => option.value === value)?.value ?? 'left';
  const { doc, selection } = editor.state;
  if (selection.empty) return alignmentOf(selection.$from.parent.attrs.textAlign);

  const alignments = new Set<Alignment>();
  doc.nodesBetween(selection.from, selection.to, (node) => {
    if (node.type.name === 'paragraph' || node.type.name === 'heading') {
      alignments.add(alignmentOf(node.attrs.textAlign));
    }
  });
  return alignments.size === 1 ? [...alignments][0] : null;
}

interface ToolbarProps {
  editor: Editor | null;
  fontId: EditorFontId;
  onFontChange: (fontId: EditorFontId) => void;
  outlineOpen?: boolean;
  onToggleOutline?: () => void;
  historyOpen?: boolean;
  onToggleHistory?: () => void;
  onExportMarkdown?: () => void;
}

export default function Toolbar({
  editor,
  fontId,
  onFontChange,
  outlineOpen = false,
  onToggleOutline,
  historyOpen = false,
  onToggleHistory,
  onExportMarkdown,
}: ToolbarProps) {
  const [, forceUpdate] = useState(0);

  // Undo stack changes need a React render to refresh the button states.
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
    canUndo = editor.can().undo();
    canRedo = editor.can().redo();
  } catch {
    // Plugin not ready in first render; buttons stay disabled.
  }

  const keepEditorFocus = (e: React.MouseEvent) => {
    e.preventDefault();
  };

  const activeSize = Number(editor.getAttributes('fontSize').size) || DEFAULT_FONT_SIZE;
  const changeFontSize = (delta: number) => {
    editor.chain().focus().setFontSize(Math.max(MIN_FONT_SIZE, Math.min(MAX_FONT_SIZE, activeSize + delta))).run();
  };
  const activeAlignment = getSelectedAlignment(editor);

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

        <FontPicker fontId={fontId} onChange={onFontChange} />

        <div className="font-size-control" role="group" aria-label="Cỡ chữ văn bản">
          <button type="button" className="toolbar-btn" aria-label="Giảm cỡ chữ" title="Giảm cỡ chữ văn bản"
            onMouseDown={keepEditorFocus}
            disabled={activeSize <= MIN_FONT_SIZE}
            onClick={() => changeFontSize(-1)}>
            <Minus size={13} strokeWidth={2} />
          </button>
          <span className="font-size-value" aria-live="polite">{activeSize}px</span>
          <button type="button" className="toolbar-btn" aria-label="Tăng cỡ chữ" title="Tăng cỡ chữ văn bản"
            onMouseDown={keepEditorFocus}
            disabled={activeSize >= MAX_FONT_SIZE}
            onClick={() => changeFontSize(1)}>
            <Plus size={13} strokeWidth={2} />
          </button>
        </div>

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

        <div className="alignment-control" role="group" aria-label="Căn lề đoạn văn">
          {ALIGNMENT_OPTIONS.map(({ value, label, icon: Icon }) => (
            <button key={value} type="button" className={`toolbar-btn ${activeAlignment === value ? 'is-active' : ''}`}
              onMouseDown={keepEditorFocus}
              onClick={() => {
                if (value === 'left') editor.chain().focus().unsetTextAlign().run();
                else editor.chain().focus().setTextAlign(value).run();
              }}
              title={label} aria-label={label} aria-pressed={activeAlignment === value}>
              <Icon size={15} strokeWidth={1.9} />
            </button>
          ))}
        </div>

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
