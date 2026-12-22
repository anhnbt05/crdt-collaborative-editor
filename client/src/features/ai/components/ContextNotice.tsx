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
        <Button disabled={disabled} onClick={onContinue}>{copy.continueConversation}</Button>
        <Button disabled={disabled} onClick={onStartNew}>{copy.newConversation}</Button>
      </div>
    </aside>
  );
}
