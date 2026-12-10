import { forwardRef } from 'react';
import Button, { type ButtonProps } from './Button';

interface PanelActionButtonProps extends Omit<ButtonProps, 'variant' | 'iconOnly'> {
  primary?: boolean;
}

const PanelActionButton = forwardRef<HTMLButtonElement, PanelActionButtonProps>(function PanelActionButton(
  { primary = false, className = '', ...props },
  ref,
) {
  return (
    <Button
      {...props}
      ref={ref}
      variant="unstyled"
      className={[primary ? 'release-update-btn' : 'release-copy-btn', className].filter(Boolean).join(' ')}
    />
  );
});

export default PanelActionButton;
