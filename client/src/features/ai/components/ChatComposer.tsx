import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent } from 'react';
import { ImagePlus, Send, Square, Table2, X } from 'lucide-react';
import { MAX_IMAGE_BYTES } from '../../../../../shared/images';
import Button from '../../../shared/ui/Button';
import { markdownTable } from '../../../shared/utils/markdown';
import type { useAssistant } from '../hooks/useAssistant';
import { aiErrorMessage, assistantMessages as copy } from '../model/messages';

const types = ['image/png', 'image/jpeg', 'image/webp'];

function pastedTable(data: DataTransfer): string[][] | null {
  const html = data.getData('text/html');
  if (/<table\b/i.test(html)) {
    const template = document.createElement('template');
    template.innerHTML = html;
    const table = template.content.querySelector('table');
    if (table?.rows.length) {
      return Array.from(table.rows, row => Array.from(row.cells, cell => cell.textContent ?? ''));
    }
  }
  const text = data.getData('text/plain').trimEnd();
  return text.includes('\t') && text.includes('\n') ? text.split(/\r?\n/).map(row => row.split('\t')) : null;
}

export default function ChatComposer({ chat }: { chat: ReturnType<typeof useAssistant> }) {
  const [input, setInput] = useState('');
  const [image, setImage] = useState<string>();
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const composer = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const reader = useRef<FileReader>();
  const disabled = chat.loading || !chat.session?.model_configured;
  const ready = !disabled && !reading && Boolean(input.trim() || image);
  useEffect(() => () => reader.current?.abort(), []);

  const attach = (file: File) => {
    if (!types.includes(file.type) || !file.size) return setError(aiErrorMessage('invalid_image'));
    if (file.size > MAX_IMAGE_BYTES) return setError(aiErrorMessage('body_too_large'));
    reader.current?.abort();
    const next = new FileReader();
    reader.current = next;
    setError('');
    setReading(true);
    next.onload = () => setImage(String(next.result));
    next.onerror = () => setError('Không đọc được ảnh.');
    next.onloadend = () => setReading(false);
    next.readAsDataURL(file);
  };
  const insertTable = (rows: string[][]) => {
    const columns = rows.reduce((max, row) => Math.max(max, row.length), 0);
    if (rows.length * columns > 8000 / 3) return setError('Bảng vượt quá 8.000 ký tự.');
    const field = composer.current!;
    const prefix = input.slice(0, field.selectionStart);
    const suffix = input.slice(field.selectionEnd);
    const table = markdownTable(rows);
    const text = [prefix, table, suffix].filter(Boolean).join('\n\n');
    if (text.length > 8000) return setError('Bảng và tin nhắn vượt quá 8.000 ký tự.');
    setError('');
    setInput(text);
    field.focus();
    requestAnimationFrame(() => {
      const end = text.length - suffix.length;
      field.setSelectionRange(end, end);
      field.scrollTop = field.scrollHeight;
    });
  };
  const paste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const table = pastedTable(event.clipboardData);
    const file = event.clipboardData.files[0];
    if (!file && !table) return;
    event.preventDefault();
    if (table) insertTable(table);
    else attach(file);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (chat.busy || !ready) return;
    void chat.send(input.trim() || 'Hãy mô tả ảnh này.', image);
    setInput('');
    setImage(undefined);
    setError('');
  };
  return (
    <form className="ai-composer" onSubmit={submit}>
      {error && <div className="ai-error" role="alert">{error}</div>}
      {image && <div className="ai-attachment">
        <img src={image} alt="Ảnh đính kèm" />
        <small>Chỉ gửi ảnh trong lượt này</small>
        <Button iconOnly variant="unstyled" aria-label="Gỡ ảnh" onClick={() => setImage(undefined)}><X size={16} /></Button>
      </div>}
      <textarea ref={composer} aria-label={copy.inputLabel} placeholder={copy.placeholder}
        value={input} maxLength={8000} rows={3} disabled={disabled} onPaste={paste}
        onChange={event => { setInput(event.target.value); setError(''); }}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) submit(event);
        }} />
      <div className="ai-composer-actions">
        <input type="file" hidden ref={picker} accept={types.join(',')} onChange={event => {
          const file = event.target.files?.[0];
          if (file) attach(file);
          event.target.value = '';
        }} />
        <Button iconOnly disabled={disabled || reading} aria-label="Đính kèm ảnh" title="PNG, JPEG hoặc WebP, tối đa 5 MiB"
          onClick={() => picker.current?.click()}><ImagePlus size={16} /></Button>
        <Button iconOnly disabled={disabled} aria-label="Chèn bảng vào tin nhắn" title="Chèn bảng Markdown"
          onClick={() => insertTable([['Cột 1', 'Cột 2'], ['A', 'B']])}><Table2 size={16} /></Button>
        <small>{copy.temporaryHistory} {chat.session ? copy.retention(Math.round(chat.session.history_ttl_seconds / 3600)) : copy.notConnected}</small>
        {chat.busy ? <Button aria-label={copy.stopLabel} onClick={chat.stop}><Square size={13} /> {copy.stop}</Button>
          : <Button type="submit" variant="primary" disabled={!ready}><Send size={14} /> {copy.send}</Button>}
      </div>
    </form>
  );
}
