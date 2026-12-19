import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Pin } from 'lucide-react';
import { MAX_PINNED_SNAPSHOTS } from '../../../../../shared/historyMetadata';
import Button from '../../../shared/ui/Button';
import { formatDate, formatTime, GROUP_MS, groupHistory, type HistoryEntry } from '../model/historyModel';

interface VersionButtonProps {
  entry: HistoryEntry;
  selected: boolean;
  onSelect: (id: string) => void;
}

function VersionButton({ entry, selected, onSelect }: VersionButtonProps) {
  return (
    <Button
      variant="unstyled"
      data-version-id={entry.id}
      className={`history-version ${selected ? 'is-selected' : ''}`}
      onClick={() => onSelect(entry.id)}
      aria-pressed={selected}
    >
      <span className="history-version-dot" aria-hidden="true" />
      <span className="history-version-info">
        <span className="history-version-top">
          <time className="history-version-time" dateTime={new Date(entry.timestamp).toISOString()}>
            {formatTime(entry.timestamp)}
          </time>
          {entry.kind === 'restore' && <span className="history-version-badge">Khôi phục</span>}
        </span>
        {entry.name && <span className="history-version-name">{entry.name}</span>}
        {entry.pinned && (
          <span className="history-pin-label">
            <Pin size={11} aria-hidden="true" /> Đã ghim
          </span>
        )}
        <span className="history-version-author">
          {entry.authors.join(', ') || 'Người dùng không rõ'}
        </span>
      </span>
    </Button>
  );
}

interface HistoryVersionListProps {
  entries: HistoryEntry[];
  selectedId?: string;
  onSelect: (id: string) => void;
  loading: boolean;
  error: string | null;
}

export default function HistoryVersionList({ entries, selectedId, onSelect, loading, error }: HistoryVersionListProps) {
  const [onlyPinned, setOnlyPinned] = useState(false);
  const [expandedGroup, setExpandedGroup] = useState<number | 'latest' | null>('latest');
  const groups = useMemo(() => groupHistory(entries, onlyPinned), [entries, onlyPinned]);
  const activeGroup = expandedGroup === 'latest' ? groups[0]?.[0] : expandedGroup;
  const pinnedCount = entries.filter((entry) => entry.pinned).length;

  return (
    <>
      {error && (
        <p className="history-error" role="alert">
          {error}
        </p>
      )}
      <label className="history-pin-filter">
        <input
          type="checkbox"
          checked={onlyPinned}
          onChange={(event) => {
            setOnlyPinned(event.target.checked);
            setExpandedGroup('latest');
          }}
        />
        Chỉ hiện bản ghim{' '}
        <span>
          {pinnedCount}/{MAX_PINNED_SNAPSHOTS}
        </span>
      </label>
      <div className="history-list">
        {onlyPinned && pinnedCount === 0 && (
          <p className="history-empty" role="status">
            Chưa có bản ghim.
          </p>
        )}
        {!onlyPinned && entries.length === 0 && !error && (
          <p className="history-empty" role="status">
            {loading ? 'Đang tải lịch sử…' : 'Chưa có phiên bản. Lịch sử tự cập nhật sau khi nội dung được lưu.'}
          </p>
        )}
        {groups.map(([start, versions]) => (
          <section className="history-group" key={start}>
            <Button
              variant="unstyled"
              className="history-group-trigger"
              aria-expanded={activeGroup === start}
              onClick={() => setExpandedGroup(activeGroup === start ? null : start)}
            >
              {activeGroup === start ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              <span className="history-group-label">
                <strong>{formatDate(start)}</strong>
                <span>
                  Từ {formatTime(start)} đến {formatTime(start + GROUP_MS)}
                </span>
              </span>
              <span className="history-group-count">{versions.length} bản</span>
            </Button>
            {activeGroup === start && (
              <ul className="history-version-list">
                {versions.map((entry) => (
                  <li key={entry.id}>
                    <VersionButton entry={entry} selected={selectedId === entry.id} onSelect={onSelect} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
    </>
  );
}
