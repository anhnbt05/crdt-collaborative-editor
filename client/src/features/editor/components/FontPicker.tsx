import '../../../shared/ui/picker-popover.css';
import ListboxOption from '../../../shared/ui/ListboxOption';
import ToolbarButton from '../../../shared/ui/ToolbarButton';
import { Check, ChevronDown, Type } from 'lucide-react';
import { EDITOR_FONTS, EditorFontId, getEditorFontDefinition } from '../../../shared/document/fonts';
import { useDismissiblePopover } from '../../../shared/hooks/useDismissiblePopover';

interface FontPickerProps {
  fontId: EditorFontId;
  onChange: (fontId: EditorFontId) => void;
}

export default function FontPicker({ fontId, onChange }: FontPickerProps) {
  const { open, setOpen, closePopover, containerRef, popoverRef } = useDismissiblePopover();
  const activeFont = getEditorFontDefinition(fontId);

  return (
    <div className="font-picker-wrapper" ref={containerRef}>
      <ToolbarButton
        className={`font-picker-trigger ${open ? 'is-active' : ''}`}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="listbox"
        label="Chọn phông chữ tài liệu"
        title={`Phông chữ tài liệu (${activeFont.label})`}
      >
        <Type size={14} strokeWidth={1.9} />
        <span className="font-picker-value" style={{ fontFamily: activeFont.stack }}>
          {activeFont.label}
        </span>
        <ChevronDown size={12} strokeWidth={2} />
      </ToolbarButton>

      {open && (
        <div ref={popoverRef} className="picker-popover font-popover" role="listbox" aria-label="Danh sách phông chữ">
          <div className="picker-popover-heading">Phông chữ tài liệu</div>
          <div className="font-list">
            {EDITOR_FONTS.map((item) => {
              const selected = fontId === item.id;
              return (
                <ListboxOption
                  key={item.id}
                  selected={selected}
                  className="font-option"
                  onClick={() => {
                    onChange(item.id);
                    closePopover();
                  }}
                >
                  <span className="font-option-label" style={{ fontFamily: item.stack }}>
                    {item.label}
                  </span>
                  <span className="font-option-right">
                    <span className="font-option-cat">{item.category}</span>
                    {selected && <Check size={13} strokeWidth={2.5} />}
                  </span>
                </ListboxOption>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
