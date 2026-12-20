import { GitCompareArrows, Maximize2, RotateCcw } from 'lucide-react';
import Button from '../../../shared/ui/Button';
import { useHistoryPreview } from '../hooks/useHistoryPreview';
import { formatDate, formatTime, type HistoryEntry } from '../model/historyModel';
import HistoryActionButton from './HistoryActionButton';
import HistoryPreviewFrame from './HistoryPreviewFrame';
import HistoryPreviewModal from './HistoryPreviewModal';

interface HistoryPreviewProps {
  editable?: boolean;
  entry: HistoryEntry;
  docName: string;
  userId: string;
  onEditMetadata: () => void;
  onCompare: () => void;
  onRestored: (id: string) => void;
  onRestoreNotice: (message: string) => void;
  onReview: () => void;
}

export default function HistoryPreview({
  editable = true,
  entry,
  docName,
  userId,
  onEditMetadata,
  onCompare,
  onRestored,
  onRestoreNotice,
  onReview,
}: HistoryPreviewProps) {
  const { preview, previewError, mode, expand, close, canRestore, restoring, failure, requestRestore, confirmRestore } =
    useHistoryPreview({ docName, id: entry.id, userId, onRestored, onRestoreNotice });

  const feedback = failure && (
    <>
      <p className="history-error" role="alert">
        {failure.message}
      </p>
      {failure.reviewRequired && <HistoryActionButton onClick={onReview}>Xem lại thay đổi</HistoryActionButton>}
    </>
  );
  const renderRestoreButton = (compact = false) => editable ? (
    <HistoryActionButton onClick={requestRestore} disabled={!canRestore} compact={compact}>
      <RotateCcw size={13} /> {restoring ? 'Đang khôi phục…' : 'Khôi phục phiên bản này'}
    </HistoryActionButton>
  ) : null;

  return (
    <>
      <section className="history-preview">
        <div className="history-preview-heading">
          <div className="history-preview-title">
            <strong>Bản xem trước (Chỉ xem)</strong>
            {entry.name && <span className="history-version-name">{entry.name}</span>}
            {entry.pinned && <span className="history-pin-label">Đã ghim</span>}
            <span className="history-preview-meta">
              <time dateTime={new Date(entry.timestamp).toISOString()}>
                {formatTime(entry.timestamp)} ngày {formatDate(entry.timestamp)}
              </time>
              <span>{(entry.size / 1024).toFixed(1)} KB</span>
            </span>
          </div>
          <Button
            variant="unstyled"
            className="history-expand-btn"
            onClick={expand}
            disabled={preview === null}
            title="Xem toàn trang"
            aria-label="Xem toàn trang"
          >
            <Maximize2 size={13} />
          </Button>
        </div>
        {editable && <HistoryActionButton secondary onClick={onEditMetadata} disabled={restoring}>
          Đặt tên và ghim
        </HistoryActionButton>}
        <div className="history-preview-frame">
          {preview === null ? (
            <p className="history-preview-loading" role={previewError ? 'alert' : undefined}>
              {previewError ?? 'Đang tải bản xem trước…'}
            </p>
          ) : (
            <HistoryPreviewFrame html={preview.html} fontId={preview.fontId} title="Nội dung phiên bản đã chọn" />
          )}
        </div>
        {mode === 'inline' && feedback}
        <HistoryActionButton secondary onClick={onCompare} disabled={restoring}>
          <GitCompareArrows size={14} /> So sánh phiên bản
        </HistoryActionButton>
        {renderRestoreButton()}
      </section>
      {mode !== 'inline' && preview && (
        <HistoryPreviewModal
          entry={entry}
          confirming={mode === 'confirming'}
          restoring={restoring}
          restoreButton={renderRestoreButton(true)}
          onCancel={expand}
          onConfirm={confirmRestore}
          onClose={close}
        >
          {feedback}
          <div className="history-modal-paper">
            <HistoryPreviewFrame
              html={preview.html}
              fontId={preview.fontId}
              expanded
              title="Xem toàn trang phiên bản đã chọn"
            />
          </div>
        </HistoryPreviewModal>
      )}
    </>
  );
}
