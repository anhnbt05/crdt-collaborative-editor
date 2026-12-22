import { useId, type InputHTMLAttributes, type ReactNode } from 'react';
import './form-field.css';

export default function FormField({
  label,
  hint,
  error,
  trailing,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  hint?: string;
  error?: string;
  trailing?: ReactNode;
}) {
  const id = useId();
  const feedback = error || hint;
  const describedBy =
    [props['aria-describedby'], feedback ? `${id}-feedback` : undefined]
      .filter(Boolean)
      .join(' ') || undefined;
  return (
    <div className="form-field">
      <label htmlFor={id}>{label}</label>
      <div className={`form-field-input${trailing ? ' has-trailing' : ''}`}>
        <input
          {...props}
          id={id}
          aria-invalid={error ? true : props['aria-invalid']}
          aria-describedby={describedBy}
        />
        {trailing}
      </div>
      {feedback && (
        <small
          id={`${id}-feedback`}
          className={error ? 'form-field-error' : undefined}
          aria-live="polite"
        >
          {feedback}
        </small>
      )}
    </div>
  );
}
