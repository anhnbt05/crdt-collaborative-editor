import { useState } from 'react';
import type { AdminUser } from '../../../../../shared/documentAdmin';
import Dialog from '../../../shared/ui/Dialog';
import { useDialogFocus } from '../../../shared/hooks/useDialogFocus';
import Button from '../../../shared/ui/Button';

export default function DeleteUserDialog({
  user,
  busy,
  error,
  onClose,
  onConfirm,
}: {
  user: AdminUser;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: (confirmation: string) => void;
}) {
  const { dialogRef, closeRef } = useDialogFocus(() => {
    if (!busy) onClose();
  });
  const [confirmation, setConfirmation] = useState('');
  const expected = user.email;
  const blockedByDocs = user.ownedDocuments > 0;

  return (
    <Dialog
      className="admin-dialog"
      ref={dialogRef}
      labelledBy="admin-delete-user-title"
      aria-describedby="admin-delete-user-description"
      backdropClassName="admin-dialog-backdrop"
    >
      <h2 id="admin-delete-user-title">Xóa tài khoản người dùng?</h2>
      <p>
        <strong>{user.name}</strong> ({user.email})
      </p>
      <p id="admin-delete-user-description">
        {blockedByDocs
          ? `Tài khoản này đang sở hữu ${user.ownedDocuments} tài liệu đang hoạt động. Bạn cần xóa các tài liệu đó trước khi xóa tài khoản.`
          : 'Tài khoản, các phiên đăng nhập và quyền cộng tác của người dùng này sẽ bị xóa vĩnh viễn.'}
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy && !blockedByDocs && confirmation.trim().toLowerCase() === expected)
            onConfirm(confirmation);
        }}
      >
        {!blockedByDocs && (
          <>
            <label htmlFor="admin-delete-user-confirmation">
              Nhập lại email bên dưới để xác nhận
            </label>
            <code className="admin-confirmation-id">{expected}</code>
            <input
              id="admin-delete-user-confirmation"
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              autoComplete="off"
              spellCheck={false}
              disabled={busy}
            />
          </>
        )}
        {error && (
          <p className="admin-error" role="alert">
            {error}
          </p>
        )}
        <div className="admin-dialog-actions">
          <Button ref={closeRef} disabled={busy} onClick={onClose}>
            {blockedByDocs ? 'Đóng' : 'Hủy'}
          </Button>
          {!blockedByDocs && (
            <Button
              variant="danger"
              type="submit"
              disabled={busy || confirmation.trim().toLowerCase() !== expected}
            >
              {busy ? 'Đang xóa…' : 'Xác nhận xóa'}
            </Button>
          )}
        </div>
      </form>
    </Dialog>
  );
}
