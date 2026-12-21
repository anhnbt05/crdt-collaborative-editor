import { useState, type FormEvent } from 'react';
import { accessRequest, useAccessSession, type Session } from '../../../shared/access/session';
import { signInWithIdentifier, signOut } from '../../access/api/authApi';
import { errorMessage } from '../../access/model/presentation';
import { signInErrors } from '../../access/model/accountValidation';
import { useFieldValidation } from '../../../shared/hooks/useFieldValidation';

export function useAdminSignIn() {
  const { session, setSession } = useAccessSession();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const validation = useFieldValidation(signInErrors(identifier, password), 'admin-login');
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
    identifier,
    password,
    field: validation.field,
    setIdentifier: (value: string) => {
      setIdentifier(value);
      validation.touch('identifier');
      setError('');
    },
    setPassword: (value: string) => {
      setPassword(value);
      validation.touch('password');
      setError('');
    },
    busy,
    error,
    submit: (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (!validation.validate(event.currentTarget)) return;
      return run(async () => {
        await signInWithIdentifier(identifier, password);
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
