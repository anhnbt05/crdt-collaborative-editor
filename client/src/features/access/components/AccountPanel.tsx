import { CheckCircle2, LoaderCircle } from 'lucide-react';
import Button from '../../../shared/ui/Button';
import FormField from '../../../shared/ui/FormField';
import PasswordField from '../../../shared/ui/PasswordField';
import googleLogo from '../assets/google-g.png';
import { useAccountForm } from '../hooks/useAccountForm';
import { registrationPasswordHint, type AccountMode } from '../model/accountValidation';
import { credentialPolicy } from '../../../../../shared/credentials';
import '../account.css';

const titles: Record<AccountMode, string> = {
  login: 'Chào mừng trở lại',
  register: 'Tạo không gian của bạn',
  verify: 'Xác nhận email',
  'verification-requested': 'Kiểm tra email',
};

export function AccountPanel({ onSignedIn }: { onSignedIn?: () => void }) {
  const form = useAccountForm(onSignedIn);
  const { session, mode, busy } = form;
  const registering = mode === 'register';
  const verifying = mode === 'verify';
  const requiresNewPassword = registering && session.features?.managedAuth;
  return (
    <section className="access-card account-card">
      <h2>{titles[mode]}</h2>
      {mode === 'verification-requested' && (
        <p className="account-description">
          Đã tiếp nhận yêu cầu cho {form.identifier}. Hãy kiểm tra email để xem hướng dẫn xác nhận
          hoặc đăng nhập tài khoản. Nếu đã có tài khoản, bạn cũng có thể về đăng nhập ngay.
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
      {mode === 'verification-requested' ? (
        <div className="verification-next">
          <p>Bạn chưa nhận được thư? Kiểm tra spam hoặc yêu cầu gửi lại.</p>
          <p>Nếu trước đây bạn dùng Google, hãy về đăng nhập và chọn “Tiếp tục với Google”.</p>
          <Button disabled={busy} onClick={() => void form.resend()}>
            Gửi lại email xác nhận
          </Button>
          <Button variant="ghost" onClick={form.login}>
            Về đăng nhập
          </Button>
        </div>
      ) : (
        <form noValidate onSubmit={(e) => void form.submit(e)}>
          {!verifying && (
            <FormField
              {...form.field('identifier')}
              label={mode === 'login' ? 'Email hoặc username' : 'Email'}
              type={mode === 'login' ? 'text' : 'email'}
              placeholder={mode === 'login' ? 'Email hoặc username' : 'ban@example.com'}
              required
              disabled={busy}
              maxLength={credentialPolicy.email.maxLength}
              autoCapitalize="none"
              spellCheck={false}
              value={form.identifier}
              autoComplete={mode === 'login' ? 'username' : 'email'}
              onChange={(e) => form.setIdentifier(e.target.value)}
            />
          )}
          {registering && (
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
          {!verifying && (
            <PasswordField
              {...form.field('password')}
              label="Mật khẩu"
              required
              disabled={busy}
              minLength={requiresNewPassword ? credentialPolicy.password.minLength : undefined}
              maxLength={credentialPolicy.password.maxLength}
              hint={requiresNewPassword ? registrationPasswordHint : undefined}
              value={form.password}
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              onChange={(e) => form.setPassword(e.target.value)}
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
              : registering
                ? 'Tạo tài khoản'
                : verifying
                  ? 'Xác nhận email'
                  : 'Đăng nhập'}
            {busy && <LoaderCircle size={17} className="auth-spinner" aria-hidden="true" />}
          </Button>
        </form>
      )}
      {['login', 'register'].includes(mode) && session.features?.google && (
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
      {['login', 'register'].includes(mode) && (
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
    </section>
  );
}
