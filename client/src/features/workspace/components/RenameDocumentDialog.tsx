import { useState } from 'react';
import { X } from 'lucide-react';
import Button from '../../../shared/ui/Button';
import Dialog from '../../../shared/ui/Dialog';
import FormField from '../../../shared/ui/FormField';
import { useDialogFocus } from '../../../shared/hooks/useDialogFocus';
import type { WorkspaceDocument } from '../../../../../shared/workspace';

export default function RenameDocumentDialog({
  document,
  busy,
  error,
  onSave,
  onClose,
}: {
  document: WorkspaceDocument;
  busy: boolean;
  error: string;
  onSave: (id: string, title: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(document.title);
  const { dialogRef, closeRef } = useDialogFocus(() => {
    if (!busy) onClose();
  }, true);
  return (
    <Dialog
      ref={dialogRef}
      labelledBy="rename-document-title"
      backdropClassName="access-overlay"
      className="access-dialog workspace-dialog"
      onBackdropClose={() => {
        if (!busy) onClose();
      }}
    >
      <Button
        ref={closeRef}
        variant="ghost"
        iconOnly
        className="workspace-dialog-close"
        aria-label="Đóng"
        disabled={busy}
        onClick={onClose}
      >
        <X size={20} />
      </Button>
      <h2 id="rename-document-title">Đổi tên tài liệu</h2>
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (await onSave(document.id, title.trim())) onClose();
        }}
      >
        <FormField
          label="Tên tài liệu"
          value={title}
          maxLength={80}
          required
          onChange={(event) => setTitle(event.target.value)}
        />
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <div className="workspace-row-actions">
          <Button disabled={busy} onClick={onClose}>
            Hủy
          </Button>
          <Button variant="primary" type="submit" disabled={busy || !title.trim()}>
            {busy ? 'Đang lưu…' : 'Lưu tên tài liệu'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
