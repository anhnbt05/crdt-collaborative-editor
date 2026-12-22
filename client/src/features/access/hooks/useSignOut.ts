import { useState } from 'react';
import { useAccessSession } from '../../../shared/access/session';
import { signOut } from '../api/authApi';
import { errorMessage } from '../model/presentation';

export function useSignOut(beforeSignOut: () => Promise<void>) {
  const { session, setSession } = useAccessSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await beforeSignOut();
      await signOut(session);
      setSession({ enabled: session.enabled, features: session.features, account: null });
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return { submit, busy, error };
}
