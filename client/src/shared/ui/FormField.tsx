import { useId, type InputHTMLAttributes, type ReactNode } from 'react';
import './form-field.css';

export default function FormField({
  label,
  hint,
  trailing,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string; trailing?: ReactNode }) {
  const id = useId();
  return (
    <div className="form-field">
      <label htmlFor={id}>{label}</label>
      <div className={`form-field-input${trailing ? ' has-trailing' : ''}`}>
        <input {...props} id={id} aria-describedby={hint ? `${id}-hint` : undefined} />
        {trailing}
      </div>
      {hint && <small id={`${id}-hint`}>{hint}</small>}
    </div>
  );
}
