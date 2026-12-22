import { forwardRef, type ButtonHTMLAttributes } from 'react';
import './button.css';

export type ButtonVariant =
  | 'secondary'
  | 'primary'
  | 'danger'
  | 'ghost'
  | 'inverse'
  | 'header'
  | 'unstyled';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  iconOnly?: boolean;
}

function variantClass(variant: ButtonVariant): string {
  if (variant === 'unstyled') return '';
  if (variant === 'header') return 'header-action-btn';
  return `ui-button ui-button--${variant}`;
}

/** Shared native button behavior, with visual variants independent of page layout. */
const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', iconOnly = false, type = 'button', className = '', ...props },
  ref,
) {
  const classes = [variantClass(variant), iconOnly ? 'ui-button--icon' : '', className]
    .filter(Boolean)
    .join(' ');

  return <button {...props} ref={ref} type={type} className={classes} />;
});

export default Button;
