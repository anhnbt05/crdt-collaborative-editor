import { useState, type FormEvent } from 'react';
import { accessRequest, useAccessSession, type Session } from '../../../shared/access/session';
import { signOut } from '../../access/api/authApi';
import { errorMessage } from '../../access/model/presentation';

export function useAdminSignIn() {
  const { session, setSession } = useAccessSession();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function run(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }
  return {
    session,
    username,
    password,
    setUsername,
    setPassword,
    busy,
    error,
    submit: (event: FormEvent) => {
      event.preventDefault();
      return run(async () => {
        await accessRequest('auth/sign-in/username', { username: username.trim(), password });
        setPassword('');
        setSession(await accessRequest<Session>('auth/session'));
      });
    },
    logout: () =>
      run(async () => {
        await signOut(session);
        setSession(await accessRequest<Session>('auth/session'));
      }),
  };
}
