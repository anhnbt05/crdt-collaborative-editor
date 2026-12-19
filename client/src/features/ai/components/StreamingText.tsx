import { lazy, Suspense, useEffect, useRef, useState } from 'react';

function PlainText({ text }: { text: string }) {
  return <span>{text}</span>;
}

const FormattedText = lazy(() => import('./FormattedText').catch(() => ({ default: PlainText })));

/** Smooth bursts from the real token stream without issuing additional API requests. */
export default function StreamingText({ text, streaming, formatted = false }: {
  text: string; streaming: boolean; formatted?: boolean;
}) {
  const [visible, setVisible] = useState(streaming ? 0 : text.length);
  const count = useRef(visible);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      count.current = text.length;
      setVisible(text.length);
      return;
    }
    let frame = 0;
    const advance = () => {
      count.current = Math.min(text.length, count.current + Math.max(1, Math.ceil((text.length - count.current) / 8)));
      setVisible(count.current);
      if (count.current < text.length) frame = requestAnimationFrame(advance);
    };
    frame = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(frame);
  }, [text]);
  // Array.from keeps surrogate pairs intact when revealing non-ASCII text.
  const safeText = Array.from(text).slice(0, visible).join('');
  const plain = <PlainText text={safeText} />;
  return (
    <div>
      {formatted ? (
        <Suspense fallback={plain}>
          <FormattedText text={safeText} />
        </Suspense>
      ) : plain}
      {streaming && <span className="ai-caret" aria-hidden="true" />}
    </div>
  );
}
