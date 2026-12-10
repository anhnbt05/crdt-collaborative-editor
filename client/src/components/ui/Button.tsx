import { forwardRef, type ButtonHTMLAttributes } from 'react';
import './button.css';

export type ButtonVariant = 'secondary' | 'primary' | 'danger' | 'inverse' | 'header';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  iconOnly?: boolean;
}

/** Shared native button behavior, with visual variants independent of page layout. */
const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({
  variant = 'secondary', iconOnly = false, type = 'button', className = '', ...props
}, ref) {
  const classes = [
    variant === 'header' ? 'header-action-btn' : `ui-button ui-button--${variant}`,
    iconOnly ? 'ui-button--icon' : '',
    className,
  ].filter(Boolean).join(' ');

  return <button {...props} ref={ref} type={type} className={classes} />;
});

export default Button;
