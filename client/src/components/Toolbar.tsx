import type { Editor } from '@tiptap/react';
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
import ToolbarButton from './toolbar/ToolbarButton';
import { MAX_FONT_SIZE, MIN_FONT_SIZE } from '../extensions/fontSize';
import type { EditorFontId } from '../document/fonts';
import { useToolbarState } from '../hooks/useToolbarState';

const ALIGNMENT_OPTIONS = [
  { value: 'left', label: 'Căn trái', icon: AlignLeft },
  { value: 'center', label: 'Căn giữa', icon: AlignCenter },
  { value: 'right', label: 'Căn phải', icon: AlignRight },
  { value: 'justify', label: 'Căn đều hai bên', icon: AlignJustify },
] as const;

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
  const state = useToolbarState(editor);
  if (!editor || !state) return null;

  const { canUndo, canRedo, activeSize, activeAlignment } = state;
  const changeFontSize = (delta: number) => {
    const size = Math.max(MIN_FONT_SIZE, Math.min(MAX_FONT_SIZE, activeSize + delta));
    editor.chain().focus().setFontSize(size).run();
  };

  return (
    <div className="toolbar" role="toolbar" aria-label="Công cụ định dạng văn bản">
      <div className="toolbar-group toolbar-group-main">
        <div className="toolbar-row toolbar-row-utility">
          <div className="toolbar-cluster">
            <ToolbarButton onClick={onExportMarkdown} label="Tải Markdown">
              <Download size={15} strokeWidth={1.9} />
              <span className="toolbar-label">Markdown</span>
            </ToolbarButton>
            <ToolbarButton
              onClick={onToggleOutline}
              label="Mục lục tài liệu"
              active={outlineOpen}
            >
              <ListTree size={15} strokeWidth={1.9} />
              <span className="toolbar-label">Mục lục</span>
            </ToolbarButton>
          </div>

          <div className="toolbar-separator" />

          <div className="toolbar-cluster">
            <ToolbarButton
              onClick={() => editor.chain().focus().undo().run()}
              disabled={!canUndo}
              title="Hoàn tác (Ctrl+Z)"
              label="Hoàn tác"
            >
              <Undo2 size={15} strokeWidth={1.9} />
            </ToolbarButton>
            <ToolbarButton
              onClick={() => editor.chain().focus().redo().run()}
              disabled={!canRedo}
              title="Làm lại (Ctrl+Y / Ctrl+Shift+Z)"
              label="Làm lại"
            >
              <Redo2 size={15} strokeWidth={1.9} />
            </ToolbarButton>
          </div>
        </div>

        <div className="toolbar-separator toolbar-separator-desktop" />

        <div className="toolbar-row toolbar-row-typography">
          <div className="toolbar-cluster toolbar-cluster-font">
            <FontPicker fontId={fontId} onChange={onFontChange} />

            <div className="font-size-control" role="group" aria-label="Cỡ chữ văn bản">
              <ToolbarButton
                label="Giảm cỡ chữ"
                title="Giảm cỡ chữ văn bản"
                preserveEditorFocus
                disabled={activeSize <= MIN_FONT_SIZE}
                onClick={() => changeFontSize(-1)}
              >
                <Minus size={13} strokeWidth={2} />
              </ToolbarButton>
              <span className="font-size-value" aria-live="polite">{activeSize}px</span>
              <ToolbarButton
                label="Tăng cỡ chữ"
                title="Tăng cỡ chữ văn bản"
                preserveEditorFocus
                disabled={activeSize >= MAX_FONT_SIZE}
                onClick={() => changeFontSize(1)}
              >
                <Plus size={13} strokeWidth={2} />
              </ToolbarButton>
            </div>
          </div>

          <div className="toolbar-separator" />

          <div className="toolbar-cluster toolbar-cluster-marks">
            <ToolbarButton
              preserveEditorFocus
              onClick={() => editor.chain().focus().toggleBold().run()}
              title="In đậm (Ctrl+B)"
              label="In đậm"
              active={state.bold}
            >
              <Bold size={15} strokeWidth={2.2} />
            </ToolbarButton>
            <ToolbarButton
              preserveEditorFocus
              onClick={() => editor.chain().focus().toggleItalic().run()}
              title="In nghiêng (Ctrl+I)"
              label="In nghiêng"
              active={state.italic}
            >
              <Italic size={15} strokeWidth={1.9} />
            </ToolbarButton>
          </div>
        </div>

        <div className="toolbar-separator toolbar-separator-desktop" />

        <div className="toolbar-row toolbar-row-blocks">
          <div className="toolbar-cluster">
            <ToolbarButton
              preserveEditorFocus
              onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
              label="Tiêu đề 1"
              active={state.heading1}
            >
              <Heading1 size={16} strokeWidth={1.9} />
            </ToolbarButton>
            <ToolbarButton
              preserveEditorFocus
              onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
              label="Tiêu đề 2"
              active={state.heading2}
            >
              <Heading2 size={16} strokeWidth={1.9} />
            </ToolbarButton>
          </div>

          <div className="toolbar-separator" />

          <div className="alignment-control" role="group" aria-label="Căn lề đoạn văn">
            {ALIGNMENT_OPTIONS.map(({ value, label, icon: Icon }) => (
              <ToolbarButton
                key={value}
                preserveEditorFocus
                onClick={() => {
                  const chain = editor.chain().focus();
                  if (value === 'left') {
                    chain.unsetTextAlign().run();
                  } else {
                    chain.setTextAlign(value).run();
                  }
                }}
                label={label}
                active={activeAlignment === value}
              >
                <Icon size={15} strokeWidth={1.9} />
              </ToolbarButton>
            ))}
          </div>

          <div className="toolbar-separator" />

          <div className="toolbar-cluster">
            <ToolbarButton
              preserveEditorFocus
              onClick={() => editor.chain().focus().toggleBulletList().run()}
              label="Danh sách"
              active={state.bulletList}
            >
              <List size={15} strokeWidth={1.9} />
            </ToolbarButton>
            <ToolbarButton
              preserveEditorFocus
              onClick={() => editor.chain().focus().toggleOrderedList().run()}
              label="Danh sách đánh số"
              active={state.orderedList}
            >
              <ListOrdered size={15} strokeWidth={1.9} />
            </ToolbarButton>
          </div>
        </div>
      </div>

      <div className="toolbar-group toolbar-group-history">
        <ToolbarButton
          onClick={onToggleHistory}
          className="toolbar-history-btn"
          label="Lịch sử phiên bản"
          active={historyOpen}
        >
          <History size={14} strokeWidth={1.9} />
          <span className="toolbar-label">Lịch sử</span>
        </ToolbarButton>
      </div>
    </div>
  );
}
