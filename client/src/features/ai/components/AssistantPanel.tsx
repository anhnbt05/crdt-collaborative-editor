import { useRef, useState } from 'react';
import { Bot } from 'lucide-react';
import Button from '../../../shared/ui/Button';
import { assistantMessages as copy } from '../model/messages';
import '../styles/assistant.css';

type ConversationView = typeof import('./Conversation').default;

export interface AssistantPanelProps {
  owner?: string;
  documentId?: string;
  documentTitle?: string;
  onOpenDocument?: (id: string) => void;
}

export default function AssistantPanel(props: AssistantPanelProps) {
  const [open, setOpen] = useState(false);
  const [Conversation, setConversation] = useState<ConversationView>();
  const [failed, setFailed] = useState(false);
  const [approvalBusy, setApprovalBusy] = useState(false);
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
  const close = () => {
    if (approvalBusy) return;
    setOpen(false);
    requestAnimationFrame(() => trigger.current?.focus());
  };
  return (
    <div className="ai-widget">
      {open &&
        (Conversation ? (
          <Conversation
            {...props}
            onClose={close}
            onApprovalBusyChange={setApprovalBusy}
          />
        ) : (
          <div
            id="ai-conversation-panel"
            className="ai-panel ai-empty"
            role="status"
          >
            {failed ? (
              <>
                <p>{copy.loadFailed}</p>
                <Button onClick={() => void show()}>{copy.retry}</Button>
              </>
            ) : (
              copy.loading
            )}
          </div>
        ))}
      <Button
        ref={trigger}
        className="ai-launcher"
        variant="unstyled"
        iconOnly
        disabled={approvalBusy}
        aria-label={open ? copy.hide : copy.open}
        title={open ? copy.hide : copy.open}
        aria-expanded={open}
        aria-controls={open ? 'ai-conversation-panel' : undefined}
        aria-haspopup="dialog"
        onClick={() => (open ? close() : void show())}
      >
        <Bot size={24} strokeWidth={1.75} aria-hidden="true" />
      </Button>
    </div>
  );
}
