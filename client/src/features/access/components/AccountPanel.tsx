import { CheckCircle2, LoaderCircle } from 'lucide-react';
import Button from '../../../shared/ui/Button';
import FormField from '../../../shared/ui/FormField';
import PasswordField from '../../../shared/ui/PasswordField';
import googleLogo from '../assets/google-g.png';
import { useAccountForm } from '../hooks/useAccountForm';
import AccountSessions from './AccountSessions';
import { credentialHints } from '../model/accountValidation';
import { credentialPolicy } from '../../../../../shared/credentials';
import '../account.css';

export function AccountPanel({
  onClose,
  beforeLogout,
}: {
  onClose?: () => void;
  beforeLogout?: () => Promise<void>;
}) {
  const form = useAccountForm(onClose, beforeLogout);
  const { session, mode, busy } = form;
  const action = mode === 'verify' || mode === 'reset';
  const signedIn = !!session.account && !action;
  const title = signedIn
    ? 'Tài khoản của bạn'
    : mode === 'register'
      ? 'Tạo không gian của bạn'
      : mode === 'verify-sent' || mode === 'verify'
        ? 'Xác nhận email'
        : mode === 'forgot' || mode === 'reset'
          ? 'Đặt lại mật khẩu'
          : 'Chào mừng trở lại';
  return (
    <section className={`access-card account-card ${signedIn ? 'is-account' : ''}`}>
      <h2>{title}</h2>
      {(signedIn || mode !== 'login') && (
        <p className="account-description">
          {signedIn
            ? session.account?.username
              ? `@${session.account.username}`
              : session.account?.email
            : mode === 'verify-sent'
              ? `Email xác nhận đã được gửi đến ${form.identifier}. Nhấn nút “Xác nhận email” trong thư để tiếp tục.`
              : mode === 'verify'
                ? 'Xác nhận địa chỉ email để bắt đầu sử dụng workspace của bạn.'
                : mode === 'register'
                  ? 'Tạo tài khoản để lưu giữ ý tưởng và bắt đầu cộng tác.'
                  : mode === 'forgot'
                    ? 'Nhập email của bạn. Chúng mình sẽ gửi liên kết đặt lại mật khẩu.'
                    : 'Tiếp tục những điều bạn đang viết.'}
        </p>
      )}
      {form.notice && (
        <p className="form-notice" role="status">
          <CheckCircle2 size={16} aria-hidden="true" />
          {form.notice}
        </p>
      )}
      {form.error && (
        <div className="form-error" role="alert">
          <p>{form.error}</p>
          {form.error.includes('xác nhận') && mode === 'login' && (
            <Button disabled={busy} onClick={() => void form.resend()}>
              Gửi lại email xác nhận
            </Button>
          )}
        </div>
      )}
      {mode === 'verify-sent' ? (
        <div className="verification-next">
          <p>Bạn chưa nhận được thư? Kiểm tra spam hoặc yêu cầu gửi lại.</p>
          <Button disabled={busy} onClick={() => void form.resend()}>
            Gửi lại email xác nhận
          </Button>
          <Button variant="ghost" onClick={form.login}>
            Về đăng nhập
          </Button>
        </div>
      ) : (
        <form noValidate onSubmit={(e) => void form.submit(e)}>
          {!signedIn && !action && (
            <FormField
              {...form.field('identifier')}
              label={mode === 'login' ? 'Email hoặc username' : 'Email'}
              type={mode === 'login' ? 'text' : 'email'}
              placeholder={mode === 'login' ? 'Email hoặc username' : 'ban@example.com'}
              required
              disabled={busy}
              maxLength={credentialPolicy.email.maxLength}
              hint={mode === 'login' ? credentialHints.identifier : undefined}
              autoCapitalize="none"
              spellCheck={false}
              value={form.identifier}
              autoComplete={mode === 'login' ? 'username' : 'email'}
              onChange={(e) => form.setIdentifier(e.target.value)}
            />
          )}
          {(signedIn || mode === 'register') && (
            <FormField
              {...form.field('name')}
              label="Tên hiển thị"
              required
              disabled={busy}
              maxLength={credentialPolicy.name.maxLength}
              value={form.name}
              autoComplete="name"
              placeholder="Bạn muốn được gọi là gì?"
              onChange={(e) => form.setName(e.target.value)}
            />
          )}
          {((mode === 'login' && !signedIn) ||
            mode === 'register' ||
            (signedIn && form.newPassword)) && (
            <PasswordField
              {...form.field('password')}
              label={signedIn ? 'Mật khẩu hiện tại' : 'Mật khẩu'}
              required
              disabled={busy}
              minLength={
                session.features?.managedAuth && mode === 'register'
                  ? credentialPolicy.password.minLength
                  : undefined
              }
              maxLength={credentialPolicy.password.maxLength}
              hint={
                mode === 'register' && session.features?.managedAuth
                  ? credentialHints.newPassword
                  : credentialHints.password
              }
              value={form.password}
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              onChange={(e) => form.setPassword(e.target.value)}
            />
          )}
          {(signedIn || mode === 'reset') && (
            <PasswordField
              {...form.field('newPassword')}
              label={signedIn ? 'Mật khẩu mới (tùy chọn)' : 'Mật khẩu mới'}
              disabled={busy}
              minLength={
                session.features?.managedAuth ? credentialPolicy.password.minLength : undefined
              }
              maxLength={credentialPolicy.password.maxLength}
              hint={credentialHints.newPassword}
              required={mode === 'reset'}
              value={form.newPassword}
              autoComplete="new-password"
              onChange={(e) => form.setNewPassword(e.target.value)}
            />
          )}
          <Button
            variant="primary"
            className="account-submit"
            type="submit"
            disabled={busy}
            aria-busy={busy}
          >
            {busy
              ? 'Đang xử lý…'
              : signedIn
                ? 'Lưu thay đổi'
                : mode === 'register'
                  ? 'Tạo tài khoản'
                  : mode === 'verify'
                    ? 'Xác nhận email'
                    : mode === 'forgot'
                      ? 'Gửi hướng dẫn đặt lại'
                      : mode === 'reset'
                        ? 'Lưu mật khẩu mới'
                        : 'Đăng nhập'}
            {busy && <LoaderCircle size={17} className="auth-spinner" aria-hidden="true" />}
          </Button>
        </form>
      )}
      {!signedIn && mode === 'login' && session.features?.managedAuth && (
        <Button
          className="auth-forgot"
          variant="ghost"
          disabled={busy}
          onClick={() => form.setMode('forgot')}
        >
          Quên mật khẩu?
        </Button>
      )}
      {!signedIn && ['login', 'register'].includes(mode) && session.features?.google && (
        <div className="auth-social">
          <div className="auth-alternative">
            <span>hoặc tiếp tục với</span>
          </div>
          <Button className="google-sign-in" disabled={busy} onClick={() => void form.google()}>
            <img src={googleLogo} width="20" height="20" alt="" />
            Tiếp tục với Google
          </Button>
        </div>
      )}
      {!signedIn && ['login', 'register'].includes(mode) && (
        <p className="auth-switch">
          {mode === 'login' ? 'Bạn chưa có tài khoản?' : 'Bạn đã có tài khoản?'}
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => form.setMode(mode === 'register' ? 'login' : 'register')}
          >
            {mode === 'register' ? 'Đã có tài khoản' : 'Tạo tài khoản mới'}
          </Button>
        </p>
      )}
      {mode === 'forgot' && (
        <Button variant="ghost" onClick={form.login}>
          Về đăng nhập
        </Button>
      )}
      {signedIn && session.features?.managedAuth && (
        <AccountSessions userId={session.account!.id} />
      )}
      {signedIn && (
        <Button
          className="account-logout"
          variant="ghost"
          disabled={busy}
          onClick={() => void form.logout()}
        >
          Đăng xuất
        </Button>
      )}
    </section>
  );
}
