import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { accessRequest, AccessContext, type Session } from '../../../shared/access/session';
import { readCached, cache } from '../infrastructure/sessionCache';
import '../access.css';

const SESSION_KEY = 'syncwrite:session';
const SESSION_CHANGED = 'syncwrite:session-changed';

export function AccessProvider({ children }: { children: ReactNode }) {
  const [session, setCurrent] = useState<Session | null>(null);
  const generation = useRef(0);
  const [error, setError] = useState(false);
  const setSession = useCallback((value: Session) => {
    generation.current += 1;
    cache(SESSION_KEY, value);
    setCurrent(value);
    try {
      localStorage.setItem(SESSION_CHANGED, crypto.randomUUID());
    } catch {
      /* Other tabs refresh periodically. */
    }
  }, []);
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
  }, []);
  if (!session)
    return (
      <main className="access-card">
        {error ? 'Không kết nối được máy chủ. Hãy tải lại trang.' : 'Đang kiểm tra phiên đăng nhập…'}
      </main>
    );
  return <AccessContext.Provider value={{ session, setSession }}>{children}</AccessContext.Provider>;
}
