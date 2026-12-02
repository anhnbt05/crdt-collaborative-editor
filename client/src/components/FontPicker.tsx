import React from 'react';
import { Check, ChevronDown, Type } from 'lucide-react';
import { EDITOR_FONTS, getEditorFontDefinition } from '../theme/themes';
import { useTheme } from '../theme/ThemeContext';
import { useDismissiblePopover } from '../hooks/useDismissiblePopover';

export default function FontPicker() {
  const { editorFont, setEditorFont } = useTheme();
  const { open, setOpen, containerRef } = useDismissiblePopover();
  const activeFont = getEditorFontDefinition(editorFont);

  return (
    <div className="font-picker-wrapper" ref={containerRef}>
      <button
        type="button"
        className={`toolbar-btn font-picker-trigger ${open ? 'is-active' : ''}`}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label="Chọn phông chữ soạn thảo"
        title="Phông chữ soạn thảo"
      >
        <Type size={14} strokeWidth={1.9} />
        <span className="font-picker-value" style={{ fontFamily: activeFont.stack }}>
          {activeFont.label}
        </span>
        <ChevronDown size={12} strokeWidth={2} />
      </button>

      {open && (
        <div className="font-popover" role="listbox" aria-label="Danh sách phông chữ">
          <div className="theme-popover-header">Phông chữ</div>
          <div className="font-list">
            {EDITOR_FONTS.map((item) => {
              const selected = editorFont === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className={`font-option ${selected ? 'is-selected' : ''}`}
                  onClick={() => {
                    setEditorFont(item.id);
                    setOpen(false);
                  }}
                >
                  <span className="font-option-label" style={{ fontFamily: item.stack }}>
                    {item.label}
                  </span>
                  <span className="font-option-right">
                    <span className="font-option-cat">{item.category}</span>
                    {selected && <Check size={13} strokeWidth={2.5} />}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
