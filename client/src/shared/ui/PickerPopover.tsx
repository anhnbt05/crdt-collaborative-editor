import { forwardRef, type ReactNode } from 'react';
import './picker-popover.css';

interface PickerPopoverProps {
  label: string;
  role: 'listbox' | 'group';
  className: string;
  heading?: string;
  children: ReactNode;
}

const PickerPopover = forwardRef<HTMLDivElement, PickerPopoverProps>(function PickerPopover(
  { label, role, className, heading, children },
  ref,
) {
  return (
    <div ref={ref} className={`picker-popover ${className}`} role={role} aria-label={label}>
      {heading && <div className="picker-popover-heading">{heading}</div>}
      {children}
    </div>
  );
});

export default PickerPopover;
