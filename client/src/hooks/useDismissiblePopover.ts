import { useEffect, useLayoutEffect, useRef, useState } from 'react';

const VIEWPORT_MARGIN = 10;

export function useDismissiblePopover<
  T extends HTMLElement = HTMLDivElement,
  P extends HTMLElement = HTMLDivElement,
>() {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<T | null>(null);
  const popoverRef = useRef<P | null>(null);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        containerRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
      }
    };
    const handleClickOutside = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handleClickOutside);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handleClickOutside);
    };
  }, [open]);

  useLayoutEffect(() => {
    const popover = popoverRef.current;
    if (!open || !popover) return;

    const adjustPosition = () => {
      popover.style.removeProperty('--popover-shift-x');
      const rect = popover.getBoundingClientRect();
      const maxRight = document.documentElement.clientWidth - VIEWPORT_MARGIN;
      const shiftX = Math.max(VIEWPORT_MARGIN - rect.left, Math.min(0, maxRight - rect.right));
      popover.style.setProperty('--popover-shift-x', `${shiftX}px`);
    };

    adjustPosition();
    const observer = new ResizeObserver(adjustPosition);
    observer.observe(popover);
    if (containerRef.current) observer.observe(containerRef.current);
    window.addEventListener('resize', adjustPosition);
    window.addEventListener('scroll', adjustPosition, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', adjustPosition);
      window.removeEventListener('scroll', adjustPosition, true);
      popover.style.removeProperty('--popover-shift-x');
    };
  }, [open]);

  return { open, setOpen, containerRef, popoverRef };
}
