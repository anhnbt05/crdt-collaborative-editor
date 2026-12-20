import { accessRequest, useAccessSession } from '../access/session';
import PanelActionButton from '../ui/PanelActionButton';
import Button from '../ui/Button';
import { useId, useRef, useState, type FormEvent } from 'react';
import { ArrowRight, Plus } from 'lucide-react';
import { parseDocumentInput } from '../utils/documentName';

interface DocumentActionsProps {
  docName: string;
  initialMode: 'create' | 'open';
  onOpen: (id: string, title?: string, invitation?: string) => void;
}

export default function DocumentActions({ docName, initialMode, onOpen }: DocumentActionsProps) {
  const { session } = useAccessSession();
  const [mode, setMode] = useState(initialMode);
  const [title, setTitle] = useState('');
  const [reference, setReference] = useState(docName);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const id = useId();
  const creating = mode === 'create';
  const value = creating ? title : reference;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!value.trim() || submitting) return;
    setSubmitting(true);
    try {
      const id = creating
        ? session.enabled
          ? (await accessRequest<{ docName: string }>('documents', {})).docName
          : crypto.randomUUID()
        : parseDocumentInput(reference, window.location.origin);
      const invitation = !creating && /^(https?:|\?doc=)/i.test(reference.trim())
        ? new URLSearchParams(new URL(reference, window.location.origin).hash.slice(1)).get('invite') ?? undefined
        : undefined;
      onOpen(id, creating ? title.trim() : undefined, invitation);
    } catch (cause) {
      setError(creating ? 'Không tạo được tài liệu. Hãy kiểm tra phiên đăng nhập và kết nối.' : cause instanceof Error ? cause.message : 'Không mở được tài liệu. Hãy thử lại.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="document-actions">
      <form className="inline-edit-form" onSubmit={submit}>
        <label htmlFor={id}>{creating ? 'Tên tài liệu mới' : 'Liên kết hoặc mã tài liệu'}</label>
        <input
          ref={inputRef}
          id={id}
          className="inline-edit-input"
          type="text"
          value={value}
          onChange={(event) => {
            if (creating) setTitle(event.target.value);
            else setReference(event.target.value);
            setError('');
          }}
          placeholder={creating ? 'Ví dụ Kế hoạch ra mắt' : 'Dán liên kết hoặc nhập mã tài liệu'}
          maxLength={creating ? 80 : undefined}
          autoComplete="off"
          spellCheck={false}
          aria-describedby={id + '-help'}
          aria-invalid={Boolean(error)}
        />
        <p id={id + '-help'}>
          {creating
            ? 'Tài liệu mới có liên kết riêng, kể cả khi trùng tên.'
            : session.enabled ? 'Dán liên kết cộng tác hoặc nhập mã đầy đủ. Bạn cần quyền truy cập tài liệu.' : 'Dán liên kết cộng tác hoặc nhập mã đầy đủ. Tài liệu cũ có thể mở bằng tên. Mã chưa tồn tại sẽ mở một tài liệu trống.'}
        </p>
        {error && (
          <p className="document-action-error" role="alert">
            {error}
          </p>
        )}
        <Button variant="unstyled" type="submit" className="inline-edit-submit" disabled={!value.trim() || submitting}>
          {creating ? <Plus size={16} aria-hidden="true" /> : <ArrowRight size={16} aria-hidden="true" />}
          {creating ? 'Tạo tài liệu' : 'Mở tài liệu'}
        </Button>
      </form>
      <PanelActionButton
        className="document-create-btn"
        disabled={submitting}
        onClick={() => {
          setMode(creating ? 'open' : 'create');
          setError('');
          window.requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
        }}
      >
        {creating ? 'Mở tài liệu' : 'Tạo tài liệu mới'}
      </PanelActionButton>
    </div>
  );
}
