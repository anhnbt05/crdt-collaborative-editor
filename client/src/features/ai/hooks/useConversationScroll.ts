import { useCallback, useLayoutEffect, useRef, useState } from 'react';

export function useConversationScroll(conversationId: string | null) {
  const viewport = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const [showLatest, setShowLatest] = useState(false);

  const scrollToLatest = useCallback(() => {
    following.current = true;
    setShowLatest(false);
    if (viewport.current) viewport.current.scrollTop = viewport.current.scrollHeight;
  }, []);

  const trackScroll = useCallback(() => {
    const element = viewport.current;
    if (!element) return;
    following.current = element.scrollHeight - element.scrollTop - element.clientHeight < 48;
    setShowLatest(!following.current);
  }, []);

  useLayoutEffect(scrollToLatest, [conversationId, scrollToLatest]);

  useLayoutEffect(() => {
    const element = content.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      if (following.current) scrollToLatest();
    });
    observer.observe(element);
    if (viewport.current) observer.observe(viewport.current);
    return () => observer.disconnect();
  }, [scrollToLatest]);

  return { viewport, content, showLatest, trackScroll, scrollToLatest };
}
