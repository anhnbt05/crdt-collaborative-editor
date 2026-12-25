import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export default function MovablePortal({
  container,
  children,
}: {
  container: HTMLElement | null;
  children: ReactNode;
}) {
  const fallback = useRef<HTMLDivElement>(null);
  const [host] = useState(() => {
    const element = document.createElement('div');
    element.style.display = 'contents';
    return element;
  });
  // Moving one host preserves child state when the destination container changes.
  useLayoutEffect(() => {
    const target = container ?? fallback.current;
    // Browsers blur a focused element when it moves, which would drop what the user is typing.
    const focused = document.activeElement;
    target?.appendChild(host);
    if (focused instanceof HTMLElement && host.contains(focused))
      focused.focus({ preventScroll: true });
  }, [container, host]);
  useLayoutEffect(() => () => host.remove(), [host]);
  return (
    <>
      <div ref={fallback} style={{ display: 'contents' }} />
      {createPortal(children, host)}
    </>
  );
}
