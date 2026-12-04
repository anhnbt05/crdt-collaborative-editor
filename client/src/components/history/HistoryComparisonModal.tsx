import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, RefreshCw, X } from 'lucide-react';
import type { ComparisonSource, HistoryComparison } from '../../../../shared/historyComparison';
import { resolveEditorFontId } from '../../document/fonts';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import HistoryPreviewFrame from './HistoryPreviewFrame';
import { type HistoryEntry } from './historyModel';

interface Props {
  docName: string;
  entries: HistoryEntry[];
  initialId: string;
  onClose: () => void;
}

function sourceTime(timestamp: number): string {
  return new Date(timestamp).toLocaleString('vi-VN', { hour12: false });
}

function sourceDetails(source: ComparisonSource): string {
  return source.id === 'live'
    ? `Live trên máy chủ · Chụp lúc ${sourceTime(source.timestamp)}`
    : `${source.name ? `${source.name} · ` : ''}${source.pinned ? 'Đã ghim · ' : ''}${sourceTime(source.timestamp)} · ${source.authors.join(', ') || 'Người dùng không rõ'}`;
}

export default function HistoryComparisonModal({ docName, entries, initialId, onClose }: Props) {
  const { dialogRef, closeRef } = useDialogFocus(onClose);
  const [from, setFrom] = useState(initialId);
  const [to, setTo] = useState('live');
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<HistoryComparison | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [revisionError, setRevisionError] = useState(false);
  const current = result?.from.id === from && result.to.id === to ? result : null;

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void (async () => {
      try {
        const query = new URLSearchParams({ doc: docName, from, to });
        const response = await fetch(`/api/history/compare?${query}`, { signal: controller.signal });
        if (!response.ok) {
          if (response.status === 404) throw new Error('Phiên bản đã hết hạn hoặc không còn tồn tại. Hãy chọn lại nguồn hoặc thử lại.');
          if (response.status === 413) throw new Error('Tài liệu quá lớn để so sánh theo khối. Hãy xem trước từng phiên bản.');
          if (response.status === 409 || response.status === 422) throw new Error('Phiên bản này có cấu trúc chưa được hỗ trợ để so sánh.');
          throw new Error('Không tải được so sánh từ máy chủ. Hãy kiểm tra kết nối và thử lại.');
        }
        const data = await response.json() as HistoryComparison;
        if (controller.signal.aborted) return;
        setResult(data);
        setStale(false);
        setRevisionError(false);
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Không tải được so sánh');
      } finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [docName, from, to, attempt]);

  useEffect(() => {
    if (!current?.liveRevision) return;
    const controller = new AbortController();
    let pending = false;
    const check = async () => {
      if (pending) return;
      pending = true;
      try {
        const response = await fetch(`/api/history/revision?${new URLSearchParams({ doc: docName })}`, { signal: controller.signal });
        if (!response.ok) throw new Error('revision-unavailable');
        const data = await response.json() as { revision: string };
        if (controller.signal.aborted) return;
        if (typeof data.revision !== 'string') throw new Error('revision-unavailable');
        if (data.revision !== current.liveRevision) setStale(true);
        setRevisionError(false);
      } catch { if (!controller.signal.aborted) setRevisionError(true); }
      finally { pending = false; }
    };
    // Check immediately as live may have changed while the comparison was loading.
    void check();
    const timer = window.setInterval(() => { void check(); }, 2000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [docName, current]);

  const options = (selected: string, other: string) => <>
    <option value="live" disabled={other === 'live'}>Live trên máy chủ</option>
    {!entries.some((entry) => entry.id === selected) && selected !== 'live' && <option value={selected}>Phiên bản đã chọn (không còn trong danh sách)</option>}
    {entries.map((entry) => <option key={entry.id} value={entry.id}>
      {entry.name ? `${entry.name} · ` : ''}{entry.pinned ? 'Đã ghim · ' : ''}{sourceTime(entry.timestamp)} · {entry.authors.join(', ') || 'Người dùng không rõ'} · {entry.id.slice(0, 8)}
    </option>)}
  </>;

  return createPortal(
    <div className="history-modal-backdrop" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div ref={dialogRef} className="history-modal history-comparison" role="dialog" aria-modal="true" aria-labelledby="history-comparison-title">
        <div className="history-modal-header">
          <div className="history-modal-title"><strong id="history-comparison-title">So sánh nội dung · Chỉ đọc</strong></div>
          <button ref={closeRef} type="button" className="toolbar-btn" aria-label="Đóng so sánh" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="history-comparison-controls">
          <div className="history-comparison-sources">
            <label>Từ<select aria-label="Từ" value={from} onChange={(event) => setFrom(event.target.value)}>{options(from, to)}</select></label>
            <ArrowDown size={16} aria-hidden="true" />
            <label>Đến<select aria-label="Đến" value={to} onChange={(event) => setTo(event.target.value)}>{options(to, from)}</select></label>
          </div>
          <p>So sánh văn bản theo khối; chưa so sánh định dạng chi tiết. Tác giả được ghi theo phiên bản, không theo từng khối.</p>
          {(from === 'live' || to === 'live') && <p>Live lấy từ máy chủ tại thời điểm chụp, không gồm bản nháp chưa đồng bộ trên thiết bị.</p>}
          {current && <div className="history-comparison-metadata"><p><strong>Từ:</strong> {sourceDetails(current.from)}</p><p><strong>Đến:</strong> {sourceDetails(current.to)}</p></div>}
          {current && stale && <p role="status" className="history-comparison-notice">Có thay đổi mới. Kết quả đang xem được giữ nguyên tới khi bạn làm mới.</p>}
          {current && revisionError && <p role="status">Chưa kiểm tra được thay đổi mới trên máy chủ. Bạn có thể thử làm mới so sánh.</p>}
          {error && <p className="history-error" role="alert">{error}{current ? ' Đang giữ kết quả của lần tải trước.' : ''}</p>}
          <div className="history-comparison-actions">
            <button type="button" className="history-restore-btn is-compact" disabled={loading} onClick={() => setAttempt((value) => value + 1)}>
              <RefreshCw size={13} /> {error ? 'Thử lại so sánh' : 'Làm mới so sánh'}
            </button>
            {loading && <span role="status">Đang tải so sánh…</span>}
            {current && !error && !current.hasChanges && <span role="status">Văn bản giống nhau; định dạng có thể khác.</span>}
          </div>
        </div>
        <div className="history-modal-body">
          {current && <div className="history-modal-paper"><HistoryPreviewFrame html={current.html} fontId={resolveEditorFontId(current.to.fontId)} expanded title="Kết quả so sánh nội dung" /></div>}
        </div>
      </div>
    </div>, document.body,
  );
}
