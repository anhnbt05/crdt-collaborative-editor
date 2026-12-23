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
  resendVerification,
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

export function useAccountForm(onSignedIn?: () => void) {
  const { session, setSession } = useAccessSession();
  const authAction = useAuthAction();
  const action = new URLSearchParams(authAction.slice(1));
  const [mode, setMode] = useState<AccountMode>(action.has('verify') ? 'verify' : 'login');
  const [identifier, setIdentifier] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(() => {
    const code = new URLSearchParams(window.location.search).get('error');
    return code ? errorMessage(new AccessError(400, code)) : '';
  });
  const [notice, setNotice] = useState('');
  const validation = useFieldValidation<AccountField>(
    accountFieldErrors({
      mode,
      managed: !!session.features?.managedAuth,
      identifier,
      name,
      password,
    }),
    mode,
  );
  useEffect(() => {
    if (authAction) setMode('verify');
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
      await submitIdentity(session, mode === 'register' ? 'register' : 'login', {
        name,
        identifier,
        password,
      });
      setPassword('');
      if (mode === 'register' && session.features?.managedAuth) {
        setMode('verification-requested');
        return;
      }
      await refresh();
      onSignedIn?.();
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
    busy,
    error,
    notice,
    submit,
    google: () => run(googleSignIn),
    resend: () =>
      run(async () => {
        await resendVerification(identifier);
        setNotice('Đã tiếp nhận yêu cầu gửi lại. Thư chỉ được gửi nếu tài khoản cần xác nhận.');
      }),
    login: () => {
      clearAuthAction();
      setMode('login');
      setError('');
      setNotice('');
    },
  };
}
