import type { ReactNode } from 'react';
import { AccessContext } from '../../../shared/access/session';
import { useAccountSession } from '../hooks/useAccountSession';
import '../access.css';

export function AccessProvider({ children }: { children: ReactNode }) {
  const { session, setSession, error } = useAccountSession();
  if (!session)
    return (
      <main className="access-card">
        {error
          ? 'Không kết nối được máy chủ. Hãy tải lại trang.'
          : 'Đang kiểm tra phiên đăng nhập…'}
      </main>
    );
  return (
    <AccessContext.Provider value={{ session, setSession }}>{children}</AccessContext.Provider>
  );
}
