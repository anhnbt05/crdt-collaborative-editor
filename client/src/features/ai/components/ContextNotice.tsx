import Button from '../../../shared/ui/Button';
import { assistantMessages as copy } from '../model/messages';

interface ContextNoticeProps {
  disabled: boolean;
  onContinue: () => void;
  onStartNew: () => void;
}

export default function ContextNotice({ disabled, onContinue, onStartNew }: ContextNoticeProps) {
  return (
    <aside className="ai-context-notice" aria-label={copy.contextNoticeLabel}>
      <p role="status">{copy.contextNotice}</p>
      <div className="ai-context-actions">
        <Button variant="ghost" disabled={disabled} aria-label={copy.continueConversation} onClick={onContinue}>
          {copy.continueAction}
        </Button>
        <Button disabled={disabled} aria-label={copy.newConversation} onClick={onStartNew}>
          {copy.newConversationAction}
        </Button>
      </div>
    </aside>
  );
}
