import { useDialogFocus } from '../../../shared/hooks/useDialogFocus';
import Button from '../../../shared/ui/Button';
import Dialog from '../../../shared/ui/Dialog';
import { assistantMessages as copy } from '../model/messages';

interface ResetConversationDialogProps {
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export default function ResetConversationDialog({ busy, onCancel, onConfirm }: ResetConversationDialogProps) {
  const dismiss = () => { if (!busy) onCancel(); };
  const { dialogRef, closeRef } = useDialogFocus(dismiss);

  return (
    <Dialog
      ref={dialogRef}
      className="ai-reset-dialog"
      backdropClassName="ai-reset-backdrop"
      labelledBy="ai-reset-title"
      aria-describedby="ai-reset-description"
      onBackdropClose={dismiss}
    >
      <h2 id="ai-reset-title">{copy.resetTitle}</h2>
      <p id="ai-reset-description">{copy.resetDescription}</p>
      <div className="ai-context-actions">
        <Button ref={closeRef} disabled={busy} onClick={onCancel}>{copy.cancel}</Button>
        <Button variant="danger" disabled={busy} onClick={onConfirm}>
          {busy ? copy.resetting : copy.resetConfirm}
        </Button>
      </div>
    </Dialog>
  );
}
