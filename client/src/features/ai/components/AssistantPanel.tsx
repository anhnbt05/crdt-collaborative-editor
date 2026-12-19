import { useRef, useState } from 'react';
import { Bot } from 'lucide-react';
import Button from '../../../shared/ui/Button';
import { assistantMessages as copy } from '../model/messages';
import '../styles/assistant.css';

type ConversationView = typeof import('./Conversation').default;

export default function AssistantPanel() {
  const [open, setOpen] = useState(false);
  const [Conversation, setConversation] = useState<ConversationView>();
  const [failed, setFailed] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  // An unavailable chat bundle must never unmount an offline document.
  const show = async () => {
    setOpen(true);
    setFailed(false);
    if (Conversation) return;
    try {
      const module = await import('./Conversation');
      setConversation(() => module.default);
    } catch {
      setFailed(true);
    }
  };
  const close = () => { setOpen(false); requestAnimationFrame(() => trigger.current?.focus()); };
  return <div className="ai-widget">
    {open && (Conversation ? <Conversation onClose={close} /> : (
      <div id="ai-conversation-panel" className="ai-panel ai-empty" role="status">
        {failed ? <><p>Không tải được trợ lý. Hãy kiểm tra kết nối.</p>
          <Button onClick={() => void show()}>{copy.retry}</Button></> : copy.loading}
      </div>
    ))}
    <Button ref={trigger} className="ai-launcher" variant="unstyled" iconOnly
      aria-label={open ? copy.hide : copy.open} title={open ? copy.hide : copy.open}
      aria-expanded={open} aria-controls={open ? 'ai-conversation-panel' : undefined} aria-haspopup="dialog"
      onClick={() => open ? close() : void show()}>
      <Bot size={24} strokeWidth={1.75} aria-hidden="true" />
    </Button>
  </div>;
}
