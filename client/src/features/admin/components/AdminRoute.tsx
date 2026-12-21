import { LoaderCircle } from 'lucide-react';
import { useAdminSignIn } from '../hooks/useAdminSignIn';
import AuthPage from '../../access/components/AuthPage';
import BrandLogo from '../../../shared/components/BrandLogo';
import ThemePicker from '../../../shared/theme/ThemePicker';
import FormField from '../../../shared/ui/FormField';
import PasswordField from '../../../shared/ui/PasswordField';
import Button from '../../../shared/ui/Button';
import { usePageMetadata } from '../../../shared/hooks/usePageMetadata';
import AdminPage from './AdminPage';
import '../../access/account.css';
import { credentialHints } from '../../access/model/accountValidation';
import { credentialPolicy } from '../../../../../shared/credentials';
import '../styles/admin.css';

export default function AdminRoute() {
  const form = useAdminSignIn();
  usePageMetadata('admin', 'Quản trị hệ thống');
  if (form.session.account?.systemRole === 'admin') return <AdminPage />;
  return (
    <div className="app-shell is-home is-auth-page">
      <header className="app-header">
        <a href="/" aria-label="Trang bắt đầu">
          <BrandLogo />
        </a>
        <ThemePicker />
      </header>
      <main className="app-main">
        {form.session.account ? (
          <section className="admin-access" aria-labelledby="admin-denied-title">
            <h1 id="admin-denied-title">Bạn chưa có quyền quản trị</h1>
            <p>Tài khoản hiện tại có thể tiếp tục sử dụng workspace của mình.</p>
            <a href="/">Về workspace</a>
            <Button onClick={() => void form.logout()} disabled={form.busy}>
              Dùng tài khoản khác
            </Button>
            {form.error && <p role="alert">{form.error}</p>}
          </section>
        ) : (
          <AuthPage>
            <section className="access-card account-card">
              <h2>Đăng nhập quản trị</h2>
              <p className="account-description">Sử dụng tài khoản quản trị của bạn.</p>
              {form.error && (
                <p className="form-error" role="alert">
                  {form.error}
                </p>
              )}
              <form noValidate onSubmit={(event) => void form.submit(event)}>
                <FormField
                  {...form.field('identifier')}
                  label="Email hoặc username"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  disabled={form.busy}
                  maxLength={credentialPolicy.email.maxLength}
                  hint={credentialHints.identifier}
                  value={form.identifier}
                  onChange={(event) => form.setIdentifier(event.target.value)}
                />
                <PasswordField
                  {...form.field('password')}
                  label="Mật khẩu"
                  autoComplete="current-password"
                  required
                  disabled={form.busy}
                  maxLength={credentialPolicy.password.maxLength}
                  hint={credentialHints.password}
                  value={form.password}
                  onChange={(event) => form.setPassword(event.target.value)}
                />
                <Button
                  className="account-submit"
                  type="submit"
                  variant="primary"
                  disabled={form.busy}
                  aria-busy={form.busy}
                >
                  {form.busy ? 'Đang đăng nhập…' : 'Đăng nhập'}
                  {form.busy && (
                    <LoaderCircle className="auth-spinner" size={17} aria-hidden="true" />
                  )}
                </Button>
              </form>
              <p className="auth-switch">
                <a href="/">Đăng nhập người dùng</a>
              </p>
            </section>
          </AuthPage>
        )}
      </main>
    </div>
  );
}
