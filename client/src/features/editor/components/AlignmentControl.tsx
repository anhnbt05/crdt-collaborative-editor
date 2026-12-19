import ListboxOption from '../../../shared/ui/ListboxOption';
import PickerPopover from '../../../shared/ui/PickerPopover';
import { AlignCenter, AlignJustify, AlignLeft, AlignRight, Check, ChevronDown } from 'lucide-react';
import ToolbarButton from '../../../shared/ui/ToolbarButton';
import { useDismissiblePopover } from '../../../shared/hooks/useDismissiblePopover';

const OPTIONS = [
  { value: 'left', label: 'Căn trái', icon: AlignLeft },
  { value: 'center', label: 'Căn giữa', icon: AlignCenter },
  { value: 'right', label: 'Căn phải', icon: AlignRight },
  { value: 'justify', label: 'Căn đều hai bên', icon: AlignJustify },
] as const;

const IMAGE_OPTIONS = OPTIONS.filter(item => item.value !== 'justify');

interface AlignmentControlProps {
  imageSelected: boolean;
  value: (typeof OPTIONS)[number]['value'] | null;
  onChange: (value: (typeof OPTIONS)[number]['value']) => void;
}

export default function AlignmentControl({ value, onChange, imageSelected }: AlignmentControlProps) {
  const { open, setOpen, closePopover, containerRef, popoverRef } = useDismissiblePopover();
  const options = imageSelected ? IMAGE_OPTIONS : OPTIONS;
  const label = imageSelected ? 'Căn lề ảnh' : 'Căn lề đoạn văn';
  const selected = options.find((item) => item.value === value);
  const ActiveIcon = selected?.icon ?? AlignLeft;
  return (
    <div className="alignment-control">
      <div className="alignment-buttons" role="group" aria-label={label}>
        {options.map(({ value: alignment, label, icon: Icon }) => (
          <ToolbarButton
            key={alignment}
            label={label}
            active={value === alignment}
            preserveEditorFocus
            onClick={() => onChange(alignment)}
          >
            <Icon size={15} strokeWidth={1.9} />
          </ToolbarButton>
        ))}
      </div>
      <div className="alignment-picker-wrapper" ref={containerRef}>
        <ToolbarButton
          className="alignment-picker-trigger"
          onClick={() => setOpen((current) => !current)}
          label={imageSelected ? 'Chọn căn lề ảnh' : 'Chọn căn lề đoạn văn'}
          title={selected?.label ?? 'Căn lề hỗn hợp'}
          aria-haspopup="listbox"
          aria-expanded={open}
        >
          <ActiveIcon size={17} aria-hidden="true" />
          <ChevronDown size={12} aria-hidden="true" />
        </ToolbarButton>
        {open && (
          <PickerPopover className="alignment-popover" ref={popoverRef} role="listbox" label={label}>
            {options.map(({ value: alignment, label, icon: Icon }, index) => (
              <ListboxOption
                key={alignment}
                selected={value === alignment}
                tabIndex={value === alignment || (value === null && index === 0) ? 0 : -1}
                className="editor-option"
                onClick={() => {
                  onChange(alignment);
                  closePopover();
                }}
              >
                <span className="alignment-option-label">
                  <Icon size={17} aria-hidden="true" />
                  {label}
                </span>
                {value === alignment && <Check size={14} aria-hidden="true" />}
              </ListboxOption>
            ))}
          </PickerPopover>
        )}
      </div>
    </div>
  );
}
