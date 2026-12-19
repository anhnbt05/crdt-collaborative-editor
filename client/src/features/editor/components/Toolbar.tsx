import type { Editor } from '@tiptap/react';
import {
  Archive,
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
  MoreHorizontal,
  Plus,
  Redo2,
  Undo2,
} from 'lucide-react';
import FontPicker from './FontPicker';
import ToolbarButton from '../../../shared/ui/ToolbarButton';
import { MAX_FONT_SIZE, MIN_FONT_SIZE } from '../extensions/fontSize';
import type { EditorFontId } from '../../../shared/document/fonts';
import { useToolbarState } from '../hooks/useToolbarState';
import { useDismissiblePopover } from '../../../shared/hooks/useDismissiblePopover';
import AlignmentControl from './AlignmentControl';
import TableControl, { TableQuickActions } from './TableControl';
import { TOOLBAR_HEADING_LEVELS } from '../../../shared/document/formatting';

interface ToolbarProps {
  editor: Editor | null;
  fontId: EditorFontId;
  onFontChange: (fontId: EditorFontId) => void;
  outlineOpen?: boolean;
  onToggleOutline?: () => void;
  historyOpen?: boolean;
  onToggleHistory?: () => void;
  onExportMarkdown?: () => void;
  backupCount: number;
  backupsOpen: boolean;
  onToggleBackups: () => void;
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
  backupCount,
  backupsOpen,
  onToggleBackups,
}: ToolbarProps) {
  const state = useToolbarState(editor);
  const { open, setOpen, containerRef, popoverRef } = useDismissiblePopover();
  if (!editor || !state) return null;

  const { canUndo, canRedo, activeSize, activeAlignment } = state;
  const changeFontSize = (delta: number) => {
    const size = Math.max(MIN_FONT_SIZE, Math.min(MAX_FONT_SIZE, activeSize + delta));
    editor.chain().focus().setFontSize(size).run();
  };

  return (
    <div className="toolbar" role="toolbar" aria-label="Công cụ định dạng văn bản">
      <div className="toolbar-group toolbar-group-main">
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
            {TOOLBAR_HEADING_LEVELS.map(level => {
              const Icon = level === 1 ? Heading1 : Heading2;
              return <ToolbarButton
                key={level}
                preserveEditorFocus
                onClick={() => editor.chain().focus().toggleHeading({ level }).run()}
                label={`Tiêu đề ${level}`}
                active={state[`heading${level}`]}
              >
                <Icon size={16} strokeWidth={1.9} />
              </ToolbarButton>;
            })}
          </div>

          <div className="toolbar-separator" />

          <AlignmentControl
            value={activeAlignment}
            imageSelected={state.imageSelected}
            onChange={(value) => {
              const chain = editor.chain().focus();
              if (value === 'left') chain.unsetTextAlign();
              else chain.setTextAlign(value);
              if (state.imageSelected) chain.setNodeSelection(editor.state.selection.from);
              chain.run();
            }}
          />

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
            <TableControl editor={editor} inTable={state.inTable} />
          </div>
          {state.inTable && <TableQuickActions editor={editor} />}
        </div>
      </div>

      <div className="toolbar-more-wrapper" ref={containerRef}>
        <ToolbarButton
          className="toolbar-more-trigger"
          label="Công cụ khác"
          aria-expanded={open}
          aria-controls="additional-editor-tools"
          active={open}
          onClick={() => setOpen((current) => !current)}
        >
          <MoreHorizontal size={18} />
        </ToolbarButton>
        <div id="additional-editor-tools" className={`toolbar-more-popover ${open ? 'is-open' : ''}`} ref={popoverRef}>
          <div className="toolbar-row toolbar-row-utility">
            <div className="toolbar-cluster">
              <ToolbarButton onClick={() => { onExportMarkdown?.(); setOpen(false); }} label="Tải Markdown">
                <Download size={15} strokeWidth={1.9} />
                <span className="toolbar-label">Markdown</span>
              </ToolbarButton>
              {backupCount > 0 && (
                <ToolbarButton label={`Bản sao lưu (${backupCount})`} aria-controls="draft-backups"
                  aria-expanded={backupsOpen} active={backupsOpen}
                  onClick={() => { onToggleBackups(); setOpen(false); }}>
                  <Archive size={15} />
                  <span className="toolbar-label">Bản sao lưu ({backupCount})</span>
                </ToolbarButton>
              )}
              <ToolbarButton
                onClick={() => { onToggleOutline?.(); setOpen(false); }}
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
                <span className="toolbar-utility-label">Hoàn tác</span>
              </ToolbarButton>
              <ToolbarButton
                onClick={() => editor.chain().focus().redo().run()}
                disabled={!canRedo}
                title="Làm lại (Ctrl+Y / Ctrl+Shift+Z)"
                label="Làm lại"
              >
                <Redo2 size={15} strokeWidth={1.9} />
                <span className="toolbar-utility-label">Làm lại</span>
              </ToolbarButton>
            </div>
          </div>

          <div className="toolbar-group toolbar-group-history">
            <ToolbarButton
              onClick={() => { onToggleHistory?.(); setOpen(false); }}
              className="toolbar-history-btn"
              label="Lịch sử phiên bản"
              active={historyOpen}
            >
              <History size={16} strokeWidth={1.9} />
              <span className="toolbar-label">Lịch sử</span>
            </ToolbarButton>
          </div>
        </div>
      </div>
    </div>
  );
}
