import { useState } from 'react';
import type { AdminUser } from '../../../../../shared/documentAdmin';
import Dialog from '../../../shared/ui/Dialog';
import { useDialogFocus } from '../../../shared/hooks/useDialogFocus';
import Button from '../../../shared/ui/Button';

export default function EditUserDialog({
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
  onConfirm: (body: { name?: string; newPassword?: string }) => void;
}) {
  const { dialogRef, closeRef } = useDialogFocus(() => {
    if (!busy) onClose();
  });
  const [name, setName] = useState(user.name);
  const [newPassword, setNewPassword] = useState('');
  const trimmedName = name.trim();
  const canSubmit =
    !busy && trimmedName.length > 0 && (trimmedName !== user.name || newPassword.length > 0);

  return (
    <Dialog
      className="admin-dialog"
      ref={dialogRef}
      labelledBy="admin-edit-user-title"
      aria-describedby="admin-edit-user-description"
      backdropClassName="admin-dialog-backdrop"
    >
      <h2 id="admin-edit-user-title">Chỉnh sửa người dùng</h2>
      <p id="admin-edit-user-description">
        Tài khoản: <strong>{user.email}</strong>. Nếu đặt lại mật khẩu mới, toàn bộ phiên đăng nhập
        hiện tại của người dùng sẽ bị thu hồi.
      </p>
      <form
        className="admin-dialog-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!canSubmit) return;
          onConfirm({
            ...(trimmedName !== user.name ? { name: trimmedName } : {}),
            ...(newPassword ? { newPassword } : {}),
          });
        }}
      >
        <label htmlFor="admin-edit-user-name">Tên hiển thị</label>
        <input
          id="admin-edit-user-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={80}
          disabled={busy}
          required
        />
        <label htmlFor="admin-edit-user-password">Mật khẩu mới (để trống nếu không đổi)</label>
        <input
          id="admin-edit-user-password"
          type="password"
          value={newPassword}
          onChange={(event) => setNewPassword(event.target.value)}
          maxLength={256}
          autoComplete="new-password"
          disabled={busy}
        />
        {error && (
          <p className="admin-error" role="alert">
            {error}
          </p>
        )}
        <div className="admin-dialog-actions">
          <Button ref={closeRef} disabled={busy} onClick={onClose}>
            Hủy
          </Button>
          <Button variant="primary" type="submit" disabled={!canSubmit}>
            {busy ? 'Đang lưu…' : 'Lưu thay đổi'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
