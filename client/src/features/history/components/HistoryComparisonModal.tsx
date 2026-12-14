import HistoryActionButton from './HistoryActionButton';
import ToolbarButton from '../../../shared/ui/ToolbarButton';
import Dialog from '../../../shared/ui/Dialog';
import { ArrowDown, RefreshCw, X } from 'lucide-react';
import type { ComparisonSource } from '../../../../../shared/historyComparison';
import { resolveEditorFontId } from '../../../shared/document/fonts';
import { useDialogFocus } from '../../../shared/hooks/useDialogFocus';
import HistoryPreviewFrame from './HistoryPreviewFrame';
import { type HistoryEntry } from '../model/historyModel';
import { useHistoryComparison } from '../hooks/useHistoryComparison';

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
    ? `Nội dung trên máy chủ lúc ${sourceTime(source.timestamp)}`
    : versionLabel(source);
}

function versionLabel(source: Pick<ComparisonSource, 'name' | 'pinned' | 'timestamp' | 'authors'>): string {
  const details = [source.name, source.pinned ? 'Đã ghim' : '', source.authors.join(', ') || 'Chưa rõ tác giả']
    .filter(Boolean).join(', ');
  return `${sourceTime(source.timestamp)} (${details})`;
}

export default function HistoryComparisonModal({ docName, entries, initialId, onClose }: Props) {
  const { dialogRef, closeRef } = useDialogFocus(onClose);
  const { from, setFrom, to, setTo, current, loading, error, stale, revisionError, reload } = useHistoryComparison(
    docName,
    initialId,
  );

  const options = (selected: string, other: string) => (
    <>
      <option value="live" disabled={other === 'live'}>
        Nội dung hiện tại trên máy chủ
      </option>
      {!entries.some((entry) => entry.id === selected) && selected !== 'live' && (
        <option value={selected}>Phiên bản đã chọn (không còn trong danh sách)</option>
      )}
      {entries.map((entry) => (
        <option key={entry.id} value={entry.id}>
          {versionLabel(entry)}
        </option>
      ))}
    </>
  );

  return (
    <Dialog
      ref={dialogRef}
      className="history-modal history-comparison"
      labelledBy="history-comparison-title"
      backdropClassName="history-modal-backdrop"
      onBackdropClose={onClose}
    >
      <div className="history-modal-header">
        <div className="history-modal-title">
          <strong id="history-comparison-title">So sánh nội dung</strong>
          <span>Chỉ xem</span>
        </div>
        <ToolbarButton ref={closeRef} label="Đóng so sánh" onClick={onClose}>
          <X size={16} />
        </ToolbarButton>
      </div>
      <div className="history-comparison-controls">
        <div className="history-comparison-sources">
          <label className="history-comparison-from">
            <span>Từ</span>
            <select aria-label="Từ" value={from} onChange={(event) => setFrom(event.target.value)}>
              {options(from, to)}
            </select>
          </label>
          <ArrowDown size={16} aria-hidden="true" />
          <label className="history-comparison-to">
            <span>Đến</span>
            <select aria-label="Đến" value={to} onChange={(event) => setTo(event.target.value)}>
              {options(to, from)}
            </select>
          </label>
        </div>
        <p>
          Phần bị xóa được gạch ngang màu đỏ. Phần thêm vào có màu xanh lá.
          Chỉ so sánh nội dung, chưa đánh dấu thay đổi định dạng. Tên tác giả được ghi cho cả phiên bản.
        </p>
        {(from === 'live' || to === 'live') && (
          <p>Chỉ dùng nội dung đã đồng bộ lên máy chủ tại thời điểm tải so sánh.</p>
        )}
        {current && (
          <div className="history-comparison-metadata">
            <p>
              <strong>Từ:</strong> {sourceDetails(current.from)}
            </p>
            <p>
              <strong>Đến:</strong> {sourceDetails(current.to)}
            </p>
          </div>
        )}
        {current && stale && (
          <p role="status" className="history-comparison-notice">
            Có thay đổi mới. Kết quả đang xem được giữ nguyên tới khi bạn làm mới.
          </p>
        )}
        {current && revisionError && (
          <p role="status">Chưa kiểm tra được thay đổi mới trên máy chủ. Bạn có thể thử làm mới so sánh.</p>
        )}
        {error && (
          <p className="history-error" role="alert">
            {error}
            {current ? ' Đang giữ kết quả của lần tải trước.' : ''}
          </p>
        )}
        <div className="history-comparison-actions">
          <HistoryActionButton compact disabled={loading} onClick={reload}>
            <RefreshCw size={13} /> {error ? 'Thử lại so sánh' : 'Làm mới so sánh'}
          </HistoryActionButton>
          {loading && <span role="status">Đang tải so sánh…</span>}
          {current && !error && !current.hasChanges && (
            <span role="status">Nội dung giống nhau. Định dạng có thể khác.</span>
          )}
        </div>
      </div>
      <div className="history-modal-body">
        {current && (
          <div className="history-modal-paper">
            <HistoryPreviewFrame
              html={current.html}
              fontId={resolveEditorFontId(current.to.fontId)}
              expanded
              title="Kết quả so sánh nội dung"
            />
          </div>
        )}
      </div>
    </Dialog>
  );
}
