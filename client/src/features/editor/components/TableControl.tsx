import type { Editor } from '@tiptap/react';
import { Table2 } from 'lucide-react';
import ToolbarButton from '../../../shared/ui/ToolbarButton';
import Button from '../../../shared/ui/Button';
import { useDismissiblePopover } from '../../../shared/hooks/useDismissiblePopover';

const actions = [
  ['addRowBefore', 'Thêm hàng phía trên'],
  ['addRowAfter', 'Thêm hàng phía dưới'],
  ['addColumnBefore', 'Thêm cột bên trái'],
  ['addColumnAfter', 'Thêm cột bên phải'],
  ['deleteRow', 'Xóa hàng'],
  ['deleteColumn', 'Xóa cột'],
  ['deleteTable', 'Xóa bảng'],
] as const;

export default function TableControl({ editor, inTable }: { editor: Editor; inTable: boolean }) {
  const { open, setOpen, containerRef, popoverRef } = useDismissiblePopover();
  return (
    <div className="table-control" ref={containerRef}>
      <ToolbarButton label={inTable ? 'Chỉnh sửa bảng' : 'Chèn bảng'} active={inTable}
        title={inTable ? 'Chỉnh sửa bảng' : 'Chèn bảng 3 × 3'} preserveEditorFocus
        aria-expanded={inTable ? open : undefined}
        onClick={() => {
          if (inTable) setOpen(!open);
          else editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
        }}>
        <Table2 size={16} />
      </ToolbarButton>
      {inTable && open && (
        <div className="alignment-popover" ref={popoverRef}>
          {actions.map(([command, label]) => (
            <Button key={command} variant="unstyled" className="font-option" onMouseDown={event => event.preventDefault()}
              onClick={() => {
                editor.chain().focus()[command]().run();
                setOpen(false);
              }}>{label}</Button>
          ))}
        </div>
      )}
    </div>
  );
}
