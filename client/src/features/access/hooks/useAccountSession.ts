import { useCallback, useEffect, useRef, useState } from 'react';
import { accessRequest, type Session } from '../../../shared/access/session';
import { readCached, cache } from '../infrastructure/sessionCache';
import { useQueryClient } from '@tanstack/react-query';
import { useTheme } from '../../../shared/theme/ThemeContext';
import { isThemeId } from '../../../shared/theme/themes';

const SESSION_KEY = 'syncwrite:session';
const SESSION_CHANGED = 'syncwrite:session-changed';

export function useAccountSession() {
  const queryClient = useQueryClient();
  const { setTheme } = useTheme();
  const [session, setCurrent] = useState<Session | null>(null);
  const identity = useRef<string>();
  const generation = useRef(0);
  const [error, setError] = useState(false);
  const savedTheme = session?.workspace?.theme;
  useEffect(() => {
    if (isThemeId(savedTheme)) setTheme(savedTheme);
  }, [savedTheme, setTheme]);
  const setSession = useCallback(
    (value: Session) => {
      const nextIdentity = value.account?.id || '';
      if (identity.current !== undefined && identity.current !== nextIdentity) queryClient.clear();
      identity.current = nextIdentity;
      generation.current += 1;
      cache(SESSION_KEY, value);
      setCurrent(value);
      try {
        localStorage.setItem(SESSION_CHANGED, crypto.randomUUID());
      } catch {
        /* Other tabs refresh periodically. */
      }
    },
    [queryClient],
  );
  useEffect(() => {
    let live = true;
    let initial = true;
    let pending = false;
    const refresh = async () => {
      if (pending) return;
      pending = true;
      const started = generation.current;
      try {
        const value = await accessRequest<Session>('auth/session');
        if (live && generation.current === started) {
          const nextIdentity = value.account?.id || '';
          if (identity.current !== undefined && identity.current !== nextIdentity)
            queryClient.clear();
          identity.current = nextIdentity;
          cache(SESSION_KEY, value);
          setCurrent(value);
          setError(false);
        }
      } catch {
        if (live && initial && generation.current === started) {
          const saved = readCached<Session>(SESSION_KEY);
          if (saved) setCurrent(saved);
          else setError(true);
        }
      } finally {
        pending = false;
        initial = false;
      }
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key !== SESSION_CHANGED) return;
      generation.current += 1;
      queryClient.clear();
      cache(SESSION_KEY, null);
      setCurrent(null);
      void refresh();
    };
    void refresh();
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener('online', refresh);
    window.addEventListener('syncwrite-access-changed', refresh);
    window.addEventListener('storage', onStorage);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener('online', refresh);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('syncwrite-access-changed', refresh);
    };
  }, [queryClient]);
  return { session, setSession, error };
}
