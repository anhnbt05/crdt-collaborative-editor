import React, { useEffect, useState } from 'react';

interface HistoryEntry {
  id: string;
  docName: string;
  timestamp: number;
  size: number;
}

interface HistoryPanelProps {
  docName: string;
  onRestored?: () => void;
}

function fmtTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString();
}

export default function HistoryPanel({ docName, onRestored }: HistoryPanelProps) {
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [restoring, setRestoring] = useState<string | null>(null);

  const refresh = () => {
    fetch(`/api/history?doc=${encodeURIComponent(docName)}`)
      .then(r => r.json())
      .then(list => setEntries(Array.isArray(list) ? list : []))
      .catch(() => setEntries([]));
  };

  useEffect(() => {
    refresh();
  }, [docName]);

  const restore = async (id: string) => {
    setRestoring(id);
    try {
      await fetch('/api/history/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ docName, id }),
      });
      refresh();
      onRestored?.();
    } finally {
      setRestoring(null);
    }
  };

  return (
    <div className="history-panel" role="dialog" aria-label="Lịch sử sửa chữa">
      <h3>Lịch sử</h3>
      {entries.length === 0 ? (
        <p className="history-empty">Chưa có bản lưu</p>
      ) : (
        <ul>
          {entries.map(e => (
            <li key={e.id}>
              <span className="history-time">{fmtTime(e.timestamp)}</span>
              <span className="history-size">{e.size} B</span>
              <button
                className="toolbar-btn history-restore-btn"
                title="Khôi phục bản này"
                disabled={restoring === e.id}
                onClick={() => restore(e.id)}
              >
                ↺
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
