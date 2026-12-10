import Button from '../../../shared/ui/Button';
import ToolbarButton from '../../../shared/ui/ToolbarButton';
import { useDialogFocus } from '../../../shared/hooks/useDialogFocus';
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
    editor
      .chain()
      .focus()
      .setTextSelection(pos + 1)
      .run();
    const dom = editor.view.nodeDOM(pos);
    if (dom instanceof HTMLElement) {
      const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
      dom.scrollIntoView({ behavior, block: 'center' });
    }
    onNavigate?.();
  };

  return (
    <div
      ref={dialogRef}
      className="outline-panel"
      role={isCompact ? 'dialog' : 'region'}
      aria-modal={isCompact ? 'true' : undefined}
      aria-labelledby="outline-panel-title"
    >
      <div className="drawer-header">
        <div className="drawer-title">
          <h2 id="outline-panel-title">Mục lục</h2>
          <span className="drawer-count">{headings.length}</span>
        </div>
        {onClose && (
          <ToolbarButton ref={closeRef} onClick={onClose} title="Đóng mục lục" label="Đóng mục lục">
            <X size={14} strokeWidth={2} />
          </ToolbarButton>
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
                  <Button
                    variant="unstyled"
                    className={`outline-item level-${item.level} ${isActive ? 'is-active' : ''}`}
                    onClick={() => jumpToHeading(item.pos)}
                    title={item.text}
                  >
                    <span className="outline-level-tag">H{item.level}</span>
                    <span className="outline-item-text">{item.text}</span>
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </nav>
    </div>
  );
}
