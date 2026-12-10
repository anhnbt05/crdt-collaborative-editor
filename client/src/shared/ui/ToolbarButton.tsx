import './toolbar-button.css';
import { forwardRef, type ButtonHTMLAttributes, type MouseEvent } from 'react';
import Button from './Button';

interface ToolbarButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label' | 'aria-pressed'> {
  label: string;
  active?: boolean;
  preserveEditorFocus?: boolean;
}

function keepEditorFocus(event: MouseEvent<HTMLButtonElement>) {
  event.preventDefault();
}

const ToolbarButton = forwardRef<HTMLButtonElement, ToolbarButtonProps>(function ToolbarButton(
  { label, title = label, active, preserveEditorFocus = false, className = '', children, ...props },
  ref,
) {
  const classes = ['toolbar-btn', active ? 'is-active' : '', className].filter(Boolean).join(' ');

  return (
    <Button
      {...props}
      type="button"
      ref={ref}
      variant="unstyled"
      className={classes}
      title={title}
      aria-label={label}
      aria-pressed={active}
      onMouseDown={preserveEditorFocus ? keepEditorFocus : props.onMouseDown}
    >
      {children}
    </Button>
  );
});

export default ToolbarButton;
