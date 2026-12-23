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
    target?.appendChild(host);
    return () => host.remove();
  }, [container, host]);
  return (
    <>
      <div ref={fallback} style={{ display: 'contents' }} />
      {createPortal(children, host)}
    </>
  );
}
