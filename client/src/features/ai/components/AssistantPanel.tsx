import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Bot, MessageCircle, Send, Square, Trash2, X } from 'lucide-react';
import Button from '../../../shared/ui/Button';
import { useAssistant } from '../hooks/useAssistant';
import StreamingText from './StreamingText';
import { assistantMessages as copy } from '../model/messages';
import '../styles/assistant.css';

function Conversation({ onClose }: { onClose: () => void }) {
  const chat = useAssistant();
  const [input, setInput] = useState('');
  const scroll = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { composer.current?.focus(); }, []);
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [chat.messages]);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (chat.busy || chat.loading || !input.trim() || !chat.session?.model_configured) return;
    const text = input.trim();
    setInput('');
    void chat.send(text);
  };
  return (
    <section id="ai-conversation-panel" className="ai-panel" role="dialog" aria-modal="false" aria-labelledby="ai-title" onKeyDown={event => {
      if (event.key === 'Escape') { event.stopPropagation(); onClose(); }
    }}>
      <header className="ai-panel-header">
        <div className="ai-panel-identity">
          <span className="ai-header-avatar" aria-hidden="true"><Bot size={18} /></span>
          <h2 id="ai-title">{copy.title}</h2>
        </div>
        <div className="ai-header-actions">
          <Button iconOnly variant="unstyled" aria-label={copy.clear} title={copy.clear} disabled={chat.busy || chat.loading} onClick={() => void chat.clear()}><Trash2 size={16} /></Button>
          <Button iconOnly variant="unstyled" aria-label={copy.close} title={copy.close} onClick={onClose}><X size={18} /></Button>
        </div>
      </header>
      <div className="ai-messages" ref={scroll} aria-label={copy.conversation} aria-busy={chat.busy}>
        {chat.loading && <p className="ai-empty" role="status">{copy.loading}</p>}
        {!chat.loading && chat.messages.length === 0 && <div className="ai-empty"><MessageCircle size={26} /><p>{copy.empty}</p></div>}
        {chat.messages.map(message => <article key={message.id} className={`ai-message ai-message--${message.role}`} aria-label={message.role === 'user' ? copy.user : copy.assistant}>
          <span className="ai-message-label">{message.role === 'user' ? copy.user : copy.assistant}</span>
          <div className="ai-message-text"><StreamingText text={message.content} streaming={message.state === 'streaming'} formatted={message.role === 'assistant'} /></div>
          {message.state === 'stopped' && <small>{copy.stopped}</small>}
          {message.state === 'failed' && <small>{copy.interrupted}</small>}
        </article>)}
      </div>
      {chat.error && <div className="ai-error" role="alert"><p>{chat.error}</p>{!chat.session && <Button onClick={() => void chat.retry()}>{copy.retry}</Button>}</div>}
      {chat.session && !chat.session.model_configured && <p className="ai-error" role="status">{copy.notConfigured}</p>}
      <form className="ai-composer" onSubmit={submit}>
        <textarea ref={composer} aria-label={copy.inputLabel} placeholder={copy.placeholder} value={input} maxLength={8000} rows={3}
          disabled={chat.loading || !chat.session?.model_configured} onChange={event => setInput(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); submit(event); } }} />
        <div className="ai-composer-actions"><small>{copy.temporaryHistory} {chat.session ? copy.retention(Math.round(chat.session.history_ttl_seconds / 3600)) : copy.notConnected}</small>
          {chat.busy ? <Button aria-label={copy.stopLabel} onClick={chat.stop}><Square size={13} /> {copy.stop}</Button>
            : <Button type="submit" variant="primary" disabled={chat.loading || !chat.session?.model_configured || !input.trim()}><Send size={14} /> {copy.send}</Button>}
        </div>
      </form>
    </section>
  );
}

export default function AssistantPanel() {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = () => { setOpen(false); requestAnimationFrame(() => trigger.current?.focus()); };
  return <div className="ai-widget">
    {open && <Conversation onClose={close} />}
    <Button ref={trigger} className="ai-launcher" variant="unstyled" iconOnly
      aria-label={open ? copy.hide : copy.open} title={open ? copy.hide : copy.open}
      aria-expanded={open} aria-controls={open ? 'ai-conversation-panel' : undefined} aria-haspopup="dialog"
      onClick={() => open ? close() : setOpen(true)}>
      <Bot size={24} strokeWidth={1.75} aria-hidden="true" />
    </Button>
  </div>;
}
