import { useCallback, useLayoutEffect, useRef, useState } from 'react';

function measure(element: HTMLDivElement) {
  return { top: element.scrollTop, height: element.clientHeight, contentHeight: element.scrollHeight };
}

export function useConversationScroll(conversationId: string | null) {
  const viewport = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const previous = useRef<ReturnType<typeof measure>>();
  const [showLatest, setShowLatest] = useState(false);

  const scrollToLatest = useCallback(() => {
    following.current = true;
    setShowLatest(false);
    if (viewport.current) {
      viewport.current.scrollTop = viewport.current.scrollHeight;
      previous.current = measure(viewport.current);
    }
  }, []);

  const trackScroll = useCallback(() => {
    const element = viewport.current;
    if (!element) return;
    const current = measure(element);
    const last = previous.current;
    const resized = last && (current.height !== last.height || current.contentHeight !== last.contentHeight);
    const movedUp = last && current.top < last.top - 1;
    // Layout can dispatch scroll before ResizeObserver restores the bottom position.
    if (following.current && resized && !movedUp) return;
    previous.current = current;
    following.current = current.contentHeight - current.top - current.height < 48;
    setShowLatest(!following.current);
  }, []);

  useLayoutEffect(scrollToLatest, [conversationId, scrollToLatest]);

  useLayoutEffect(() => {
    const element = content.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      if (following.current) scrollToLatest();
      else if (viewport.current) previous.current = measure(viewport.current);
    });
    observer.observe(element);
    if (viewport.current) observer.observe(viewport.current);
    return () => observer.disconnect();
  }, [scrollToLatest]);

  return { viewport, content, showLatest, trackScroll, scrollToLatest };
}
