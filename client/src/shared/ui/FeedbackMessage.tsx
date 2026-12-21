import type { ReactNode } from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import './feedback-message.css';

export default function FeedbackMessage({
  children,
  error = false,
}: {
  children: ReactNode;
  error?: boolean;
}) {
  const Icon = error ? AlertCircle : CheckCircle2;
  return (
    <div
      className={`feedback-message${error ? ' feedback-message--error' : ''}`}
      role={error ? 'alert' : 'status'}
    >
      <Icon size={16} aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}
