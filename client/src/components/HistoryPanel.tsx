import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, RotateCcw, X } from 'lucide-react';

interface HistoryEntry {
  id: string;
  docName: string;
  timestamp: number;
  size: number;
}

interface HistoryPanelProps {
  docName: string;
  onRestored?: () => void;
  onClose?: () => void;
}

function fmtTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export default function HistoryPanel({ docName, onRestored, onClose }: HistoryPanelProps) {
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [restoring, setRestoring] = useState<string | null>(null);

  const refresh = useCallback(() => {
    setLoading(true);
    fetch(`/api/history?doc=${encodeURIComponent(docName)}`)
      .then((r) => (r.ok ? r.json() : []))
      .then((list) => setEntries(Array.isArray(list) ? list : []))
      .catch(() => setEntries([]))
      .finally(() => setLoading(false));
  }, [docName]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const restore = async (id: string) => {
    setRestoring(id);
    try {
      const response = await fetch('/api/history/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ docName, id }),
      });
      if (!response.ok || !(await response.json()).applied) {
        throw new Error('Không thể khôi phục phiên bản đã chọn');
      }
      refresh();
      onRestored?.();
    } catch (error) {
      window.alert(error instanceof Error ? error.message : 'Khôi phục thất bại');
    } finally {
      setRestoring(null);
    }
  };

  return (
    <aside className="history-panel" role="dialog" aria-label="Lịch sử sửa chữa">
      <div className="history-header">
        <div className="history-title">
          <h3>Lịch sử phiên bản</h3>
          <span className="history-count">{entries.length}</span>
        </div>
        <div className="history-actions">
          <button
            type="button"
            className="toolbar-btn"
            onClick={refresh}
            disabled={loading}
            title="Làm mới"
            aria-label="Làm mới lịch sử"
          >
            <RefreshCw size={13} strokeWidth={2} />
          </button>
          {onClose && (
            <button
              type="button"
              className="toolbar-btn"
              onClick={onClose}
              title="Đóng"
              aria-label="Đóng bảng lịch sử"
            >
              <X size={14} strokeWidth={2} />
            </button>
          )}
        </div>
      </div>

      <div className="history-body">
        {entries.length === 0 ? (
          <p className="history-empty">
            Chưa có snapshot nào. Server tự động lưu phiên bản khi có thay đổi.
          </p>
        ) : (
          <ul>
            {entries.map((entry) => (
              <li key={entry.id} className="history-item">
                <div className="history-item-meta">
                  <span className="history-time">{fmtTime(entry.timestamp)}</span>
                  <span className="history-size">{entry.size} bytes</span>
                </div>
                <button
                  type="button"
                  className="history-restore-btn"
                  title="Khôi phục bản này"
                  disabled={restoring === entry.id}
                  onClick={() => restore(entry.id)}
                >
                  <RotateCcw size={12} strokeWidth={2} />
                  <span>{restoring === entry.id ? 'Đang nạp' : 'Khôi phục'}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}
