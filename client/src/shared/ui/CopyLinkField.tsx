import { useEffect, useId, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import Button from './Button';
import './copy-link-field.css';

export default function CopyLinkField({
  label,
  value,
  buttonLabel = 'Sao chép liên kết',
}: {
  label: string;
  value: string;
  buttonLabel?: string;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setCopied(false);
    setFailed(false);
    return () => clearTimeout(timer.current);
  }, [value]);
  async function copy() {
    clearTimeout(timer.current);
    setFailed(false);
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      timer.current = setTimeout(() => setCopied(false), 2200);
    } catch {
      input.current?.focus();
      input.current?.select();
      setFailed(true);
    }
  }
  return (
    <div className="copy-link-field">
      <label htmlFor={id}>{label}</label>
      <div className="copy-link-control">
        <input
          ref={input}
          id={id}
          readOnly
          value={value}
          onFocus={(event) => event.currentTarget.select()}
        />
        <Button onClick={() => void copy()} aria-label={buttonLabel}>
          {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
          <span>{copied ? 'Đã sao chép' : 'Sao chép'}</span>
        </Button>
      </div>
      <span className="visually-hidden" role="status">
        {copied ? 'Đã sao chép liên kết.' : ''}
      </span>
      {failed && (
        <p className="copy-link-error" role="alert">
          Liên kết đã được chọn. Bạn có thể sao chép thủ công.
        </p>
      )}
    </div>
  );
}
