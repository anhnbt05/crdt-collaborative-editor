import { useState, type FormEvent } from 'react';
import type { Account } from '../../../../../shared/access';
import { accessRequest, useAccessSession } from '../../../shared/access/session';
import Button from '../../../shared/ui/Button';
import { errorMessage } from '../model/presentation';

export function AccountPanel({ onClose, beforeLogout }: { onClose?: () => void; beforeLogout?: () => Promise<void> }) {
  const { session, setSession } = useAccessSession();
  const [register, setRegister] = useState(false);
  const [email, setEmail] = useState('');
  const [name, setName] = useState(session.account?.name ?? '');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await accessRequest<{ account: Account }>(
        session.account ? 'auth/account' : register ? 'auth/register' : 'auth/login',
        session.account ? { name, ...(newPassword ? { password, newPassword } : {}) } : { email, name, password },
      );
      setSession({ enabled: true, account: result.account });
      onClose?.();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="access-card">
      <h2>{session.account ? 'Tài khoản' : register ? 'Đăng ký' : 'Đăng nhập'}</h2>
      <form onSubmit={submit}>
        {session.account ? (
          <p>{session.account.email}</p>
        ) : (
          <label>
            Email
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
            />
          </label>
        )}
        {(register || session.account) && (
          <label>
            Tên hiển thị
            <input required value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
          </label>
        )}
        {(!session.account || newPassword) && (
          <label>
            {session.account ? 'Mật khẩu hiện tại' : 'Mật khẩu'}
            <input
              type="password"
              required
              maxLength={256}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={register ? 'new-password' : 'current-password'}
            />
          </label>
        )}
        {session.account && (
          <label>
            Mật khẩu mới (tùy chọn)
            <input
              type="password"
              maxLength={256}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              autoComplete="new-password"
            />
          </label>
        )}
        <Button disabled={busy} type="submit">
          {session.account ? 'Lưu thay đổi' : register ? 'Tạo tài khoản' : 'Đăng nhập'}
        </Button>
      </form>
      {!session.account && (
        <Button onClick={() => setRegister(!register)}>{register ? 'Đã có tài khoản' : 'Tạo tài khoản mới'}</Button>
      )}
      {session.account && (
        <Button
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await beforeLogout?.();
              await accessRequest('auth/logout', {});
              setSession({ enabled: true, account: null });
              onClose?.();
            } catch (cause) {
              setError(errorMessage(cause));
            } finally {
              setBusy(false);
            }
          }}
        >
          Đăng xuất
        </Button>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
