import type { ButtonHTMLAttributes, MouseEvent } from 'react';

interface ToolbarButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label' | 'aria-pressed'> {
  label: string;
  active?: boolean;
  preserveEditorFocus?: boolean;
}

function keepEditorFocus(event: MouseEvent<HTMLButtonElement>) {
  event.preventDefault();
}

export default function ToolbarButton({
  label,
  title = label,
  active,
  preserveEditorFocus = false,
  className = '',
  children,
  ...props
}: ToolbarButtonProps) {
  const classes = ['toolbar-btn', active ? 'is-active' : '', className].filter(Boolean).join(' ');

  return (
    <button
      {...props}
      type="button"
      className={classes}
      title={title}
      aria-label={label}
      aria-pressed={active}
      onMouseDown={preserveEditorFocus ? keepEditorFocus : props.onMouseDown}
    >
      {children}
    </button>
  );
}
