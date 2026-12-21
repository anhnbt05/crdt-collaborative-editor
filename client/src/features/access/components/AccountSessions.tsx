import { Monitor, ShieldCheck } from 'lucide-react';
import Button from '../../../shared/ui/Button';
import { useAccountSessions } from '../hooks/useAccountSessions';

export default function AccountSessions({ userId }: { userId: string }) {
  const sessions = useAccountSessions(userId);
  return (
    <section className="account-sessions">
      <h3>Phiên đăng nhập</h3>
      {sessions.data?.map((session) => (
        <div className="account-session" key={session.id}>
          <Monitor size={16} aria-hidden="true" />
          <div>
            <span>
              {session.userAgent?.includes('Firefox')
                ? 'Firefox'
                : session.userAgent?.includes('Edg/')
                  ? 'Microsoft Edge'
                  : session.userAgent?.includes('Chrome')
                    ? 'Chrome'
                    : session.userAgent?.includes('Safari')
                      ? 'Safari'
                      : 'Trình duyệt'}
            </span>
            <small>Đăng nhập {new Date(session.createdAt).toLocaleDateString('vi')}</small>
          </div>
        </div>
      ))}
      {sessions.isError && <p role="alert">Chưa tải được các phiên đăng nhập.</p>}
      {sessions.error && <p role="alert">{sessions.error}</p>}
      <Button
        variant="ghost"
        disabled={sessions.busy || sessions.isPending}
        onClick={() => void sessions.revoke()}
      >
        <ShieldCheck size={16} aria-hidden="true" />
        Đăng xuất các thiết bị khác
      </Button>
    </section>
  );
}
