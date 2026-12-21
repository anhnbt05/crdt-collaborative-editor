import type { CSSProperties, ReactNode } from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import './feedback-message.css';

export default function FeedbackMessage({
  children,
  error = false,
  durationMs,
}: {
  children: ReactNode;
  error?: boolean;
  durationMs?: number;
}) {
  const Icon = error ? AlertCircle : CheckCircle2;
  return (
    <div
      className={`feedback-message${error ? ' feedback-message--error' : ''}`}
      role={error ? 'alert' : 'status'}
      style={
        durationMs ? ({ '--feedback-duration': `${durationMs}ms` } as CSSProperties) : undefined
      }
    >
      {durationMs ? <span className="feedback-message-timer" aria-hidden="true" /> : null}
      <Icon size={16} aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}
