import { useEffect, useState, type FormEvent } from 'react';
import {
  accessRequest,
  AccessError,
  useAccessSession,
  type Session,
} from '../../../shared/access/session';
import {
  clearAuthAction,
  googleSignIn,
  requestPasswordReset,
  resendVerification,
  resetPassword,
  signOut,
  submitIdentity,
  verifyEmail,
} from '../api/authApi';
import { errorMessage } from '../model/presentation';
import { useAuthAction } from './useAuthAction';
import {
  accountFieldErrors,
  type AccountMode,
  type AccountField,
} from '../model/accountValidation';
import { useFieldValidation } from '../../../shared/hooks/useFieldValidation';

export function useAccountForm(onClose?: () => void, beforeLogout?: () => Promise<void>) {
  const { session, setSession } = useAccessSession();
  const authAction = useAuthAction();
  const action = new URLSearchParams(authAction.slice(1));
  const [mode, setMode] = useState<AccountMode>(
    action.has('verify') ? 'verify' : action.has('reset') ? 'reset' : 'login',
  );
  const [identifier, setIdentifier] = useState('');
  const [name, setName] = useState(session.account?.name || '');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(() => {
    const code = new URLSearchParams(window.location.search).get('error');
    return code ? errorMessage(new AccessError(400, code)) : '';
  });
  const [notice, setNotice] = useState('');
  const validation = useFieldValidation<AccountField>(
    accountFieldErrors({
      mode,
      signedIn: !!session.account,
      managed: !!session.features?.managedAuth,
      identifier,
      name,
      password,
      newPassword,
    }),
    `${mode}:${!!session.account}`,
  );
  useEffect(() => {
    if (authAction)
      setMode(new URLSearchParams(authAction.slice(1)).has('verify') ? 'verify' : 'reset');
  }, [authAction]);
  const run = async (task: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await task();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };
  const refresh = async () => setSession(await accessRequest<Session>('auth/session'));
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!validation.validate(event.currentTarget)) return;
    await run(async () => {
      if (mode === 'verify') {
        await verifyEmail(action.get('verify') || '');
        clearAuthAction();
        setMode('login');
        setNotice('Email đã được xác nhận. Bạn có thể đăng nhập.');
        return;
      }
      if (mode === 'forgot') {
        await requestPasswordReset(identifier);
        setNotice('Nếu email đã được đăng ký, bạn sẽ nhận được hướng dẫn đặt lại mật khẩu.');
        return;
      }
      if (mode === 'reset') {
        await resetPassword(action.get('reset') || '', newPassword);
        clearAuthAction();
        await refresh();
        setMode('login');
        setNotice('Đã cập nhật mật khẩu. Hãy đăng nhập lại.');
        return;
      }
      if (session.account) {
        await accessRequest('auth/account', {
          name,
          ...(newPassword ? { password, newPassword } : {}),
        });
        await refresh();
        setNewPassword('');
        setPassword('');
        setNotice('Đã lưu thông tin tài khoản.');
        return;
      }
      await submitIdentity(session, mode === 'register' ? 'register' : 'login', {
        name,
        identifier,
        password,
      });
      setPassword('');
      if (mode === 'register' && session.features?.managedAuth) {
        setMode('verify-sent');
        return;
      }
      await refresh();
      onClose?.();
    });
  };
  return {
    session,
    mode,
    field: validation.field,
    setMode: (next: AccountMode) => {
      setMode(next);
      setError('');
      setNotice('');
    },
    identifier,
    setIdentifier: (value: string) => {
      setIdentifier(value);
      validation.touch('identifier');
      setError('');
    },
    name,
    setName: (value: string) => {
      setName(value);
      validation.touch('name');
      setError('');
    },
    password,
    setPassword: (value: string) => {
      setPassword(value);
      validation.touch('password');
      setError('');
    },
    newPassword,
    setNewPassword: (value: string) => {
      setNewPassword(value);
      validation.touch('newPassword');
      setError('');
    },
    busy,
    error,
    notice,
    submit,
    google: () => run(googleSignIn),
    resend: () =>
      run(async () => {
        await resendVerification(identifier);
        setNotice('Đã yêu cầu gửi lại email. Hãy kiểm tra cả thư mục spam.');
      }),
    logout: () =>
      run(async () => {
        await beforeLogout?.();
        await signOut(session);
        await refresh();
        onClose?.();
      }),
    login: () => {
      clearAuthAction();
      setMode('login');
      setError('');
      setNotice('');
    },
  };
}
