import { useRef, useState, type FormEvent } from 'react';
import { accessRequest, useAccessSession } from '../access/session';
import { parseDocumentInput } from '../utils/documentName';

export interface DocumentActionsInput {
  docName: string;
  initialMode: 'create' | 'open';
  onOpen: (id: string, title?: string, invitation?: string) => void;
}
export function useDocumentActions({ docName, initialMode, onOpen }: DocumentActionsInput) {
  const { session } = useAccessSession();
  const [mode, setMode] = useState(initialMode);
  const [title, setTitle] = useState('');
  const [reference, setReference] = useState(docName);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const creating = mode === 'create';
  const value = creating ? title : reference;
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!value.trim() || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const id = creating
        ? session.enabled
          ? (await accessRequest<{ docName: string }>('documents', { title: title.trim() })).docName
          : crypto.randomUUID()
        : parseDocumentInput(reference, window.location.origin);
      const invitation =
        !creating && /^(https?:|\?doc=)/i.test(reference.trim())
          ? (new URLSearchParams(new URL(reference, window.location.origin).hash.slice(1)).get(
              'invite',
            ) ?? undefined)
          : undefined;
      onOpen(id, creating ? title.trim() : undefined, invitation);
    } catch (cause) {
      setError(
        creating
          ? 'Không tạo được tài liệu. Hãy kiểm tra phiên đăng nhập và kết nối.'
          : cause instanceof Error
            ? cause.message
            : 'Không mở được tài liệu. Hãy thử lại.',
      );
    } finally {
      setSubmitting(false);
    }
  }
  return {
    creating,
    value,
    error,
    submitting,
    inputRef,
    authenticated: session.enabled,
    submit,
    setValue: (value: string) => {
      if (creating) setTitle(value);
      else setReference(value);
      setError('');
    },
    toggle: () => {
      setMode(creating ? 'open' : 'create');
      setError('');
      requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
    },
  };
}
