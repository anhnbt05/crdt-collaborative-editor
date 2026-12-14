import ToolbarButton from '../../../shared/ui/ToolbarButton';
import HistoryActionButton from './HistoryActionButton';
import { useEffect, useRef } from 'react';
import Dialog from '../../../shared/ui/Dialog';
import { RotateCcw, X } from 'lucide-react';
import HistoryPreviewFrame from './HistoryPreviewFrame';
import { formatDate, formatTime, type HistoryEntry } from '../model/historyModel';
import { EditorFontId } from '../../../shared/document/fonts';
import { useDialogFocus } from '../../../shared/hooks/useDialogFocus';

interface HistoryPreviewModalProps {
  entry: HistoryEntry;
  html: string;
  fontId: EditorFontId;
  restoring: boolean;
  confirming: boolean;
  error: string | null;
  reviewRequired: boolean;
  onReview: () => void;
  onCancel: () => void;
  onConfirm: () => void;
  onClose: () => void;
  onRestore: () => void;
}

export default function HistoryPreviewModal({
  entry,
  html,
  fontId,
  restoring,
  confirming,
  error,
  reviewRequired,
  onReview,
  onCancel,
  onConfirm,
  onClose,
  onRestore,
}: HistoryPreviewModalProps) {
  const { dialogRef, closeRef } = useDialogFocus(confirming ? onCancel : onClose);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    (confirming ? cancelRef : closeRef).current?.focus();
  }, [confirming]);

  return (
    <Dialog
      ref={dialogRef}
      className="history-modal"
      labelledBy="history-modal-title"
      backdropClassName="history-modal-backdrop"
      onBackdropClose={onClose}
    >
      <div className="history-modal-header">
        <div className="history-modal-title">
          <strong id="history-modal-title">
            {confirming ? 'Xác nhận khôi phục' : 'Bản xem trước (Chỉ xem)'} lúc {formatTime(entry.timestamp)} ngày{' '}
            {formatDate(entry.timestamp)}
          </strong>
          {entry.name && <span className="history-version-name">{entry.name}</span>}
          {entry.pinned && <span className="history-pin-label">Đã ghim</span>}
          <span className="history-modal-meta">
            <span>{entry.authors.join(', ') || 'Người dùng không rõ'}</span>
            <span>{(entry.size / 1024).toFixed(1)} KB</span>
          </span>
        </div>
        <div className="history-modal-actions">
          {!confirming && (
            <HistoryActionButton compact onClick={onRestore} disabled={restoring || reviewRequired}>
              <RotateCcw size={13} /> {restoring ? 'Đang khôi phục…' : 'Khôi phục phiên bản này'}
            </HistoryActionButton>
          )}
          <ToolbarButton ref={closeRef} onClick={onClose} title="Đóng xem trước" label="Đóng xem trước">
            <X size={16} />
          </ToolbarButton>
        </div>
      </div>
      <div className="history-modal-body">
        {error && (
          <p className="history-error" role="alert">
            {error}
          </p>
        )}
        {reviewRequired && <HistoryActionButton onClick={onReview}>Xem lại thay đổi</HistoryActionButton>}
        {confirming ? (
          <div className="history-confirm">
            <p>
              Nội dung và định dạng chung sẽ được thay bằng phiên bản đã chọn. Thao tác này ảnh hưởng tới tất cả người
              đang cùng sửa tài liệu.
            </p>
            <p>
              Bản ngay trước khôi phục sẽ được giữ trong lịch sử. Những bản nháp chưa đồng bộ sẽ được giữ riêng để sao
              lưu.
            </p>
            <div className="history-modal-actions">
              <HistoryActionButton ref={cancelRef} onClick={onCancel} disabled={restoring}>
                Hủy khôi phục
              </HistoryActionButton>
              <HistoryActionButton onClick={onConfirm} disabled={restoring}>
                {restoring ? 'Đang khôi phục…' : 'Xác nhận khôi phục'}
              </HistoryActionButton>
            </div>
          </div>
        ) : (
          <div className="history-modal-paper">
            <HistoryPreviewFrame html={html} fontId={fontId} expanded title="Xem toàn trang phiên bản đã chọn" />
          </div>
        )}
      </div>
    </Dialog>
  );
}
