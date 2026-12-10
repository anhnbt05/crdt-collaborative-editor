import { forwardRef, type HTMLAttributes } from 'react';
import { createPortal } from 'react-dom';

interface DialogProps extends Omit<HTMLAttributes<HTMLDivElement>, 'role' | 'aria-modal' | 'aria-labelledby'> {
  labelledBy: string;
  backdropClassName: string;
  onBackdropClose?: () => void;
}

/** Modal structure; callers compose useDialogFocus for their dismissal and focus policy. */
const Dialog = forwardRef<HTMLDivElement, DialogProps>(function Dialog(
  { labelledBy, backdropClassName, onBackdropClose, children, ...props },
  ref,
) {
  return createPortal(
    <div
      className={backdropClassName}
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onBackdropClose?.();
      }}
    >
      <div {...props} ref={ref} role="dialog" aria-modal="true" aria-labelledby={labelledBy}>
        {children}
      </div>
    </div>,
    document.body,
  );
});

export default Dialog;
