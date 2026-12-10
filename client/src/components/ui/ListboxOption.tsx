import { forwardRef } from 'react';
import Button, { type ButtonProps } from './Button';

interface ListboxOptionProps extends Omit<ButtonProps, 'variant' | 'role' | 'aria-selected'> {
  selected: boolean;
}

const ListboxOption = forwardRef<HTMLButtonElement, ListboxOptionProps>(function ListboxOption(
  { selected, tabIndex = selected ? 0 : -1, className = '', ...props },
  ref,
) {
  const classes = [className, selected ? 'is-selected' : ''].filter(Boolean).join(' ');
  return (
    <Button
      {...props}
      ref={ref}
      variant="unstyled"
      className={classes}
      role="option"
      aria-selected={selected}
      tabIndex={tabIndex}
    />
  );
});

export default ListboxOption;
