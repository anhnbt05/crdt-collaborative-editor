import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { listAccountSessions, revokeOtherSessions } from '../api/authApi';
import { errorMessage } from '../model/presentation';

export function useAccountSessions(userId: string) {
  const query = useQuery({
    queryKey: ['account-sessions', userId],
    queryFn: listAccountSessions,
    staleTime: 5000,
    gcTime: 0,
    retry: false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const revoke = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await revokeOtherSessions();
      await query.refetch();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };
  return { ...query, busy, error, revoke };
}
