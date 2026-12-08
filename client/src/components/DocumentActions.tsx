import { useId, useRef, useState, type FormEvent } from 'react';
import { ArrowRight, Plus } from 'lucide-react';
import { parseDocumentInput } from '../utils/documentName';

interface DocumentActionsProps {
  docName: string;
  initialMode: 'create' | 'open';
  onOpen: (name: string) => void | Promise<void>;
  onCreate?: (name: string) => void | Promise<void>;
}

export default function DocumentActions({ docName, initialMode, onOpen, onCreate }: DocumentActionsProps) {
  const [mode, setMode] = useState(initialMode);
  const [title, setTitle] = useState('');
  const [reference, setReference] = useState(docName);
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const id = useId();
  const creating = mode === 'create';
  const value = creating ? title : reference;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!value.trim()) return;
    try {
      const name = creating ? title.trim() + '~' + crypto.randomUUID() : parseDocumentInput(reference, window.location.origin);
      await (creating ? onCreate ?? onOpen : onOpen)(name);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không mở được tài liệu. Hãy thử lại.');
    }
  };

  return (
    <div className="document-actions">
      <form className="inline-edit-form" onSubmit={submit}>
        <label htmlFor={id}>{creating ? 'Tên tài liệu mới' : 'Liên kết hoặc mã tài liệu'}</label>
        <input ref={inputRef} id={id} className="inline-edit-input" type="text"
          value={value} onChange={(event) => {
            if (creating) setTitle(event.target.value);
            else setReference(event.target.value);
            setError('');
          }}
          placeholder={creating ? 'Ví dụ Kế hoạch ra mắt' : 'Dán liên kết hoặc nhập mã tài liệu'}
          maxLength={creating ? 80 : undefined} autoComplete="off" spellCheck={false}
          aria-describedby={id + '-help'} aria-invalid={Boolean(error)} />
        <p id={id + '-help'}>{creating
          ? 'Tài liệu mới có liên kết riêng, kể cả khi trùng tên.'
          : 'Dán liên kết cộng tác hoặc nhập mã đầy đủ của tài liệu bạn được cấp quyền truy cập.'}</p>
        {error && <p className="document-action-error" role="alert">{error}</p>}
        <button type="submit" className="inline-edit-submit" disabled={!value.trim()}>
          {creating ? <Plus size={16} aria-hidden="true" /> : <ArrowRight size={16} aria-hidden="true" />}
          {creating ? 'Tạo tài liệu' : 'Mở tài liệu'}
        </button>
      </form>
      <button type="button" className="release-copy-btn document-create-btn" onClick={() => {
        setMode(creating ? 'open' : 'create');
        setError('');
        window.requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
      }}>{creating ? 'Mở tài liệu' : 'Tạo tài liệu mới'}</button>
    </div>
  );
}
