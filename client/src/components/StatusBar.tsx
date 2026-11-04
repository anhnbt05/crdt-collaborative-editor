import React from 'react';
import { ConnectionStatus } from '../hooks/useCollaboration';

interface StatusBarProps {
  status: ConnectionStatus;
  connectedUsers: Array<{ name: string; color: string }>;
  isSynced: boolean;
  userName: string;
  onDisconnect: () => void;
  onReconnect: () => void;
}

const statusConfig = {
  connected: { label: 'Đã kết nối', icon: '🟢' },
  connecting: { label: 'Đang kết nối...', icon: '🟡' },
  disconnected: { label: 'Mất kết nối (offline)', icon: '🔴' },
};

export default function StatusBar({
  status,
  connectedUsers,
  isSynced,
  userName,
  onDisconnect,
  onReconnect,
}: StatusBarProps) {
  const config = statusConfig[status];

  return (
    <div className="status-bar">
      <div className="status-left">
        <span className="status-indicator" title={config.label}>
          {config.icon} {config.label}
        </span>
        {isSynced && status === 'connected' && (
          <span className="sync-badge">✓ Đã đồng bộ</span>
        )}
      </div>
      <div className="status-center">
        <span className="user-count">
          👥 {connectedUsers.length + 1} người dùng
        </span>
        <div className="user-avatars">
          <span
            className="avatar"
            style={{ background: '#2563eb' }}
            title={`${userName} (bạn)`}
          >
            {userName[0].toUpperCase()}
          </span>
          {connectedUsers.map((user, i) => (
            <span
              key={i}
              className="avatar"
              style={{ background: user.color }}
              title={user.name}
            >
              {user.name[0].toUpperCase()}
            </span>
          ))}
        </div>
      </div>
      <div className="status-right">
        {status === 'connected' ? (
          <button className="status-btn disconnect" onClick={onDisconnect}>
            ⏏ Ngắt kết nối
          </button>
        ) : (
          <button className="status-btn reconnect" onClick={onReconnect}>
            🔄 Kết nối lại
          </button>
        )}
      </div>
    </div>
  );
}

