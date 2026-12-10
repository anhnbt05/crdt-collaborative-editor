import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

const VIEWPORT_MARGIN = 10;

export function useDismissiblePopover<
  T extends HTMLElement = HTMLDivElement,
  P extends HTMLElement = HTMLDivElement,
>() {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<T | null>(null);
  const popoverRef = useRef<P | null>(null);
  const closePopover = useCallback(() => {
    setOpen(false);
    window.requestAnimationFrame(() => {
      containerRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    });
  }, []);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closePopover();
        return;
      }
      if (!containerRef.current?.contains(e.target as Node)) return;
      if (popoverRef.current?.getAttribute('role') !== 'listbox') return;
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault();
      const options = [...popoverRef.current.querySelectorAll<HTMLButtonElement>('[role="option"]:not(:disabled)')];
      const current = options.indexOf(document.activeElement as HTMLButtonElement);
      let next = current + (e.key === 'ArrowUp' ? -1 : 1);
      if (e.key === 'Home') next = 0;
      if (e.key === 'End') next = options.length - 1;
      const target = options[(next + options.length) % options.length];
      for (const option of options) option.tabIndex = option === target ? 0 : -1;
      target?.focus();
    };
    const handleFocusOutside = (e: FocusEvent) => {
      if (popoverRef.current?.getAttribute('role') === 'listbox'
        && !containerRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const handleClickOutside = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handleClickOutside);
    document.addEventListener('focusin', handleFocusOutside);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handleClickOutside);
      document.removeEventListener('focusin', handleFocusOutside);
    };
  }, [open, closePopover]);

  useLayoutEffect(() => {
    const popover = popoverRef.current;
    if (!open || !popover) return;

    const adjustPosition = () => {
      const viewport = window.visualViewport;
      const left = (viewport?.offsetLeft ?? 0) + VIEWPORT_MARGIN;
      const right = (viewport?.offsetLeft ?? 0) + (viewport?.width ?? document.documentElement.clientWidth) - VIEWPORT_MARGIN;
      const bottom = (viewport?.offsetTop ?? 0) + (viewport?.height ?? document.documentElement.clientHeight) - VIEWPORT_MARGIN;
      popover.style.setProperty('--popover-max-width', `${Math.max(0, right - left)}px`);
      const rect = popover.getBoundingClientRect();
      const previousShift = Number.parseFloat(popover.style.getPropertyValue('--popover-shift-x')) || 0;
      const shiftX = Math.max(left - rect.left + previousShift, Math.min(0, right - rect.right + previousShift));
      popover.style.setProperty('--popover-shift-x', `${shiftX}px`);
      popover.style.setProperty('--popover-max-height', `${Math.max(0, bottom - rect.top)}px`);
    };

    adjustPosition();
    if (popover.getAttribute('role') === 'listbox') {
      const selected = popover.querySelector<HTMLElement>('[aria-selected="true"]')
        ?? popover.querySelector<HTMLElement>('[role="option"][tabindex="0"]');
      selected?.focus({ preventScroll: true });
      selected?.scrollIntoView({ block: 'nearest' });
    }
    const observer = new ResizeObserver(adjustPosition);
    observer.observe(popover);
    if (containerRef.current) observer.observe(containerRef.current);
    window.addEventListener('resize', adjustPosition);
    window.addEventListener('scroll', adjustPosition, true);
    window.visualViewport?.addEventListener('resize', adjustPosition);
    window.visualViewport?.addEventListener('scroll', adjustPosition);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', adjustPosition);
      window.removeEventListener('scroll', adjustPosition, true);
      window.visualViewport?.removeEventListener('resize', adjustPosition);
      window.visualViewport?.removeEventListener('scroll', adjustPosition);
      popover.style.removeProperty('--popover-shift-x');
      popover.style.removeProperty('--popover-max-width');
      popover.style.removeProperty('--popover-max-height');
    };
  }, [open]);

  return { open, setOpen, closePopover, containerRef, popoverRef };
}
