import './theme-picker.css';
import '../ui/picker-popover.css';
import ListboxOption from '../ui/ListboxOption';
import { Check, ChevronDown, Palette } from 'lucide-react';
import { THEMES, getThemeDefinition } from './themes';
import { useTheme } from './ThemeContext';
import { useDismissiblePopover } from '../hooks/useDismissiblePopover';
import Button, { type ButtonVariant } from '../ui/Button';

export default function ThemePicker({ triggerVariant = 'header' }: { triggerVariant?: ButtonVariant }) {
  const { theme, setTheme } = useTheme();
  const { open, setOpen, closePopover, containerRef, popoverRef } = useDismissiblePopover();
  const activeTheme = getThemeDefinition(theme);

  return (
    <div className="theme-picker-wrapper" ref={containerRef}>
      <Button
        variant={triggerVariant}
        className={open ? 'is-active' : ''}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label="Chọn chủ đề giao diện"
        title="Chủ đề giao diện"
      >
        <Palette size={15} strokeWidth={2} className="theme-trigger-icon" aria-hidden="true" />
        <span className="theme-trigger-dot" style={{ backgroundColor: activeTheme.swatches[2] }} aria-hidden="true" />
        <span className="header-action-label">{activeTheme.label}</span>
        <ChevronDown size={13} strokeWidth={2} />
      </Button>

      {open && (
        <div ref={popoverRef} className="picker-popover theme-popover" role="listbox" aria-label="Danh sách chủ đề">
          <div className="picker-popover-heading">Chủ đề giao diện</div>
          <div className="theme-list">
            {THEMES.map((item) => {
              const selected = theme === item.id;
              return (
                <ListboxOption
                  key={item.id}
                  selected={selected}
                  className="theme-option"
                  onClick={() => {
                    setTheme(item.id);
                    closePopover();
                  }}
                >
                  <span className="theme-option-left">
                    <span className="theme-swatches" aria-hidden="true">
                      <span className="theme-swatch-dot" style={{ backgroundColor: item.swatches[0] }} />
                      <span className="theme-swatch-dot" style={{ backgroundColor: item.swatches[1] }} />
                      <span className="theme-swatch-dot" style={{ backgroundColor: item.swatches[2] }} />
                    </span>
                    <span className="theme-option-label">{item.label}</span>
                  </span>
                  <span className="theme-option-right">
                    <span className="theme-option-tone">{item.tone}</span>
                    {selected && <Check size={14} strokeWidth={2.5} />}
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
