import { forwardRef } from 'react';
import Button, { type ButtonProps } from '../../../shared/ui/Button';

interface HistoryActionButtonProps extends Omit<ButtonProps, 'variant' | 'iconOnly'> {
  secondary?: boolean;
  compact?: boolean;
}

const HistoryActionButton = forwardRef<HTMLButtonElement, HistoryActionButtonProps>(function HistoryActionButton(
  { secondary = false, compact = false, className = '', ...props },
  ref,
) {
  const classes = [
    'history-restore-btn',
    secondary ? 'history-compare-btn' : '',
    compact ? 'is-compact' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');
  return <Button {...props} ref={ref} variant="unstyled" className={classes} />;
});

export default HistoryActionButton;
