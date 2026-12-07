import { useDialogFocus } from '../hooks/useDialogFocus';
import { Editor } from '@tiptap/react';
import { X } from 'lucide-react';
import { OutlineHeading } from '../hooks/useDocumentOutline';

interface OutlinePanelProps {
  editor: Editor | null;
  headings: OutlineHeading[];
  activeId: string | null;
  onClose?: () => void;
  onNavigate?: () => void;
  isCompact?: boolean;
}

export default function OutlinePanel({
  editor,
  headings,
  activeId,
  onClose,
  onNavigate,
  isCompact = false,
}: OutlinePanelProps) {
  const { dialogRef, closeRef } = useDialogFocus(onClose ?? (() => {}), isCompact && Boolean(onClose));
  const jumpToHeading = (pos: number) => {
    if (!editor || editor.isDestroyed) return;
    editor.chain().focus().setTextSelection(pos + 1).run();
    const dom = editor.view.nodeDOM(pos);
    if (dom instanceof HTMLElement) {
      const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
      dom.scrollIntoView({ behavior, block: 'center' });
    }
    onNavigate?.();
  };

  return (
    <aside
      ref={dialogRef}
      className="outline-panel"
      role={isCompact ? 'dialog' : 'region'}
      aria-modal={isCompact ? 'true' : undefined}
      aria-labelledby="outline-panel-title"
    >
      <div className="drawer-header">
        <div className="drawer-title">
          <h3 id="outline-panel-title">Mục lục</h3>
          <span className="drawer-count">{headings.length}</span>
        </div>
        {onClose && (
          <button
            type="button"
            ref={closeRef}
            className="toolbar-btn"
            onClick={onClose}
            title="Đóng mục lục"
            aria-label="Đóng mục lục"
          >
            <X size={14} strokeWidth={2} />
          </button>
        )}
      </div>

      <nav className="outline-body">
        {headings.length === 0 ? (
          <p className="drawer-empty">
            Chưa có đề mục nào. Hãy dùng <strong>H1</strong> hoặc <strong>H2</strong> trên thanh công cụ để tạo mục lục.
          </p>
        ) : (
          <ul className="outline-list">
            {headings.map((item) => {
              const isActive = activeId === item.id;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    className={`outline-item level-${item.level} ${isActive ? 'is-active' : ''}`}
                    onClick={() => jumpToHeading(item.pos)}
                    title={item.text}
                  >
                    <span className="outline-level-tag">H{item.level}</span>
                    <span className="outline-item-text">{item.text}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </nav>
    </aside>
  );
}
