import { Check, Wifi, WifiOff } from 'lucide-react';
import { ConnectionStatus } from '../hooks/useCollaboration';
import { EditorStats } from '../hooks/useEditorStats';

interface StatusBarProps {
  status: ConnectionStatus;
  connectedUsers: Array<{ name: string; color: string }>;
  isSynced: boolean;
  hasPendingLocalChanges: boolean;
  isBrowserOnline: boolean;
  userName: string;
  userColor: string;
  stats: EditorStats;
  onDisconnect: () => void;
  onReconnect: () => void;
}

const statusLabels: Record<ConnectionStatus, string> = {
  connected: 'Đã kết nối',
  connecting: 'Đang kết nối…',
  disconnected: 'Mất kết nối (offline)',
};

const VISIBLE_REMOTE_USERS = 3;

export default function StatusBar({
  status,
  connectedUsers,
  isSynced,
  hasPendingLocalChanges,
  isBrowserOnline,
  userName,
  userColor,
  stats,
  onDisconnect,
  onReconnect,
}: StatusBarProps) {
  return (
    <footer className="status-bar">
      <div className="status-left">
        <span className="status-indicator" title={statusLabels[status]}>
          <span className={`status-dot ${status}`} aria-hidden="true" />
          <span>{statusLabels[status]}</span>
        </span>

        {isSynced && !hasPendingLocalChanges && status === 'connected' && (
          <span className="sync-badge">
            <Check size={12} strokeWidth={2.5} />
            <span>Đã đồng bộ</span>
          </span>
        )}

        {hasPendingLocalChanges && (
          <span className="sync-badge" role="status">Đang lưu cục bộ (chờ đồng bộ)</span>
        )}

        {!isBrowserOnline && (
          <span className="offline-net-badge">Mất mạng</span>
        )}
      </div>

      <div className="status-center">
        <div className="editor-stats" aria-label="Thống kê tài liệu">
          <span>{stats.words} từ</span>
          <span>{stats.characters} ký tự</span>
        </div>
        <span className="user-count">
          {connectedUsers.length + 1} người dùng
        </span>
        <div className="user-avatars">
          <span
            className="avatar"
            style={{ backgroundColor: userColor }}
            title={`${userName} (bạn)`}
            role="img"
            aria-label={`${userName} (bạn)`}
          >
            {Array.from(userName.trim())[0]?.toUpperCase() || '?'}
          </span>
          {connectedUsers.slice(0, VISIBLE_REMOTE_USERS).map((user, i) => (
            <span
              key={`${user.name}-${i}`}
              className="avatar"
              style={{ backgroundColor: user.color }}
              title={user.name}
              role="img"
              aria-label={user.name}
            >
              {Array.from(user.name.trim())[0]?.toUpperCase() || '?'}
            </span>
          ))}
          {connectedUsers.length > VISIBLE_REMOTE_USERS && (
            <span className="avatar avatar-overflow" role="img"
              aria-label={`${connectedUsers.length - VISIBLE_REMOTE_USERS} cộng tác viên khác`}
              title={connectedUsers.slice(VISIBLE_REMOTE_USERS).map((user) => user.name).join(', ')}>
              +{connectedUsers.length - VISIBLE_REMOTE_USERS}
            </span>
          )}
        </div>
      </div>

      <div className="status-right">
        {status === 'connected' ? (
          <button type="button" className="status-btn disconnect" onClick={onDisconnect}>
            <WifiOff size={12} strokeWidth={2} />
            <span>Ngắt kết nối</span>
          </button>
        ) : (
          <button type="button" className="status-btn reconnect" onClick={onReconnect}>
            <Wifi size={12} strokeWidth={2} />
            <span>Kết nối lại</span>
          </button>
        )}
      </div>
    </footer>
  );
}
