import Button from '../../../shared/ui/Button';
import { Check, Wifi, WifiOff } from 'lucide-react';
import { ConnectionStatus } from '../hooks/useCollaboration';
import { EditorStats } from '../hooks/useEditorStats';
import type { LocalSaveStatus } from '../hooks/useLocalSaveStatus';

interface StatusBarProps {
  status: ConnectionStatus;
  connectedUsers: Array<{ name: string; color: string }>;
  isSynced: boolean;
  hasPendingLocalChanges: boolean;
  localSaveStatus: LocalSaveStatus;
  isSyncPaused: boolean;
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
  disconnected: 'Mất kết nối. Đang thử kết nối lại',
};

const VISIBLE_REMOTE_USERS = 3;

export default function StatusBar({
  status,
  connectedUsers,
  isSynced,
  hasPendingLocalChanges,
  localSaveStatus,
  isSyncPaused,
  isBrowserOnline,
  userName,
  userColor,
  stats,
  onDisconnect,
  onReconnect,
}: StatusBarProps) {
  const connectionLabel = isSyncPaused
    ? 'Đã tạm ngắt đồng bộ'
    : !isBrowserOnline
      ? 'Mất mạng. Tự kết nối lại khi có mạng'
      : statusLabels[status];
  return (
    <footer className="status-bar">
      <div className="status-left">
        <span
          className={
            'status-indicator ' +
            (!isSyncPaused && isBrowserOnline && status === 'connected' ? 'is-online' : '')
          }
          title={connectionLabel}
        >
          <span
            className={`status-dot ${!isBrowserOnline || isSyncPaused ? 'disconnected' : status}`}
            aria-hidden="true"
          />
          <span>{connectionLabel}</span>
        </span>

        <span
          className={'local-save-status ' + localSaveStatus}
          role={localSaveStatus === 'error' ? 'alert' : undefined}
          aria-live="polite"
          title={
            localSaveStatus === 'error'
              ? 'Hãy tải Markdown để sao lưu trước khi rời trang. Lần chỉnh sửa tiếp theo sẽ thử lưu lại.'
              : undefined
          }
        >
          {localSaveStatus === 'saving'
            ? 'Đang lưu trên thiết bị…'
            : localSaveStatus === 'saved'
              ? 'Đã lưu trên thiết bị'
              : 'Chưa lưu được trên thiết bị. Hãy tải Markdown để sao lưu'}
        </span>

        {isSynced &&
          !hasPendingLocalChanges &&
          status === 'connected' &&
          isBrowserOnline &&
          !isSyncPaused && (
            <span className="sync-badge">
              <Check size={12} strokeWidth={2.5} />
              <span>Đã đồng bộ</span>
            </span>
          )}

        {hasPendingLocalChanges && (
          <span className="sync-badge is-pending" role="status">
            {isSyncPaused || status !== 'connected' || !isBrowserOnline
              ? 'Chờ đồng bộ lên máy chủ'
              : 'Đang đồng bộ lên máy chủ…'}
          </span>
        )}

        {!isSynced && !hasPendingLocalChanges && !isSyncPaused && status === 'connected' && (
          <span className="sync-badge is-pending" role="status">
            Đang đồng bộ lên máy chủ…
          </span>
        )}
      </div>

      <div className="status-center">
        <div className="editor-stats" aria-label="Thống kê tài liệu">
          <span>{stats.words} từ</span>
          <span>{stats.characters} ký tự</span>
        </div>
        <span className="user-count">{connectedUsers.length + 1} người dùng</span>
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
            <span
              className="avatar avatar-overflow"
              role="img"
              aria-label={`${connectedUsers.length - VISIBLE_REMOTE_USERS} cộng tác viên khác`}
              title={connectedUsers
                .slice(VISIBLE_REMOTE_USERS)
                .map((user) => user.name)
                .join(', ')}
            >
              +{connectedUsers.length - VISIBLE_REMOTE_USERS}
            </span>
          )}
        </div>
      </div>

      <div className="status-right">
        {isSyncPaused ? (
          <Button
            variant="unstyled"
            className="status-btn reconnect"
            onClick={onReconnect}
            title="Tiếp tục đồng bộ"
          >
            <Wifi size={12} strokeWidth={2} />
            <span>Tiếp tục đồng bộ</span>
          </Button>
        ) : !isBrowserOnline ? (
          <Button
            variant="unstyled"
            className="status-btn disconnect"
            disabled
            title="Đang ngoại tuyến"
          >
            <WifiOff size={12} strokeWidth={2} />
            <span>Đang ngoại tuyến</span>
          </Button>
        ) : status === 'connecting' ? (
          <Button
            variant="unstyled"
            className="status-btn disconnect"
            disabled
            title="Đang kết nối lại"
          >
            <Wifi size={12} strokeWidth={2} />
            <span>Đang kết nối lại…</span>
          </Button>
        ) : status === 'disconnected' ? (
          <Button
            variant="unstyled"
            className="status-btn reconnect"
            onClick={onReconnect}
            title="Thử kết nối lại"
          >
            <Wifi size={12} strokeWidth={2} />
            <span>Kết nối lại</span>
          </Button>
        ) : (
          <Button
            variant="unstyled"
            className="status-btn disconnect"
            onClick={onDisconnect}
            title="Tạm ngắt đồng bộ"
          >
            <WifiOff size={12} strokeWidth={2} />
            <span>Tạm ngắt đồng bộ</span>
          </Button>
        )}
      </div>
    </footer>
  );
}
