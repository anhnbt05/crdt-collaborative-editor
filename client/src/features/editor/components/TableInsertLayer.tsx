import { useEffect, useState, type PointerEvent, type ReactNode } from 'react';
import type { Editor } from '@tiptap/react';
import { Plus } from 'lucide-react';
import Button from '../../../shared/ui/Button';
import { findTableEdge, type TableEdge } from '../infrastructure/tableEdge';

interface TableInsertLayerProps {
  editor: Editor | null;
  children: ReactNode;
}

export default function TableInsertLayer({ editor, children }: TableInsertLayerProps) {
  const [edge, setEdge] = useState<TableEdge | null>(null);
  const visible = edge !== null;

  useEffect(() => {
    if (!editor || !visible) return;
    const hide = () => setEdge(null);
    editor.on('update', hide);
    window.addEventListener('resize', hide);
    return () => {
      editor.off('update', hide);
      window.removeEventListener('resize', hide);
    };
  }, [editor, visible]);

  function hover(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === 'touch' || !(event.target instanceof Element)) return;
    if (event.target.closest('.table-insert-button')) return;
    const next = !event.buttons && editor?.isEditable
      ? findTableEdge(event.currentTarget, event.target, event.clientX, event.clientY)
      : null;
    if (next?.cell !== edge?.cell || next?.command !== edge?.command) setEdge(next);
  }

  function insert() {
    if (!editor?.isEditable || !edge || !editor.view.dom.contains(edge.cell)) return;
    const anchorCell = editor.view.posAtDOM(edge.cell, 0) - 1;
    editor.chain().focus().setCellSelection({ anchorCell })[edge.command]().run();
    setEdge(null);
  }

  return (
    <div
      className="editor-content-wrapper"
      onPointerMove={hover}
      onPointerLeave={() => setEdge(null)}
      onScrollCapture={() => setEdge(null)}
    >
      {children}
      {edge && (
        <div className={`table-insert-guide is-${edge.axis}`} style={edge.style}>
          <Button
            variant="unstyled"
            className="table-insert-button"
            aria-label={edge.axis === 'row' ? 'Thêm hàng' : 'Thêm cột'}
            onMouseDown={event => event.preventDefault()}
            onClick={insert}
          >
            <Plus size={16} aria-hidden="true" />
          </Button>
        </div>
      )}
    </div>
  );
}
