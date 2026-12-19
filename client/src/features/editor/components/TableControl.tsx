import type { Editor } from '@tiptap/react';
import { ChevronDown, Plus, Table2 } from 'lucide-react';
import ToolbarButton from '../../../shared/ui/ToolbarButton';
import Button from '../../../shared/ui/Button';
import PickerPopover from '../../../shared/ui/PickerPopover';
import { useDismissiblePopover } from '../../../shared/hooks/useDismissiblePopover';

const actions = [
  ['addRowBefore', 'Thêm hàng phía trên'],
  ['addRowAfter', 'Thêm hàng phía dưới', 'Hàng'],
  ['addColumnBefore', 'Thêm cột bên trái'],
  ['addColumnAfter', 'Thêm cột bên phải', 'Cột'],
  ['deleteRow', 'Xóa hàng'],
  ['deleteColumn', 'Xóa cột'],
  ['deleteTable', 'Xóa bảng'],
] as const;

export function TableQuickActions({ editor }: { editor: Editor }) {
  return (
    <div className="toolbar-cluster table-quick-actions">
      {actions.map(([command, label, shortcut]) => shortcut && (
        <ToolbarButton
          key={command}
          label={`Thêm ${shortcut.toLowerCase()}`}
          title={label}
          preserveEditorFocus
          onClick={() => editor.chain().focus()[command]().run()}
        >
          <Plus aria-hidden="true" /> {shortcut}
        </ToolbarButton>
      ))}
    </div>
  );
}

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
        {inTable && <ChevronDown aria-hidden="true" />}
      </ToolbarButton>
      {inTable && open && (
        <PickerPopover className="table-popover" ref={popoverRef} role="group" label="Thao tác bảng">
          {actions.map(([command, label]) => (
            <Button key={command} variant="unstyled" className="editor-option" onMouseDown={event => event.preventDefault()}
              onClick={() => {
                editor.chain().focus()[command]().run();
                setOpen(false);
              }}
            >
              {label}
            </Button>
          ))}
        </PickerPopover>
      )}
    </div>
  );
}
