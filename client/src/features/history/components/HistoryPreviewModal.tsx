import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { useDialogFocus } from '../../../shared/hooks/useDialogFocus';
import Dialog from '../../../shared/ui/Dialog';
import ToolbarButton from '../../../shared/ui/ToolbarButton';
import { formatDate, formatTime, type HistoryEntry } from '../model/historyModel';
import HistoryActionButton from './HistoryActionButton';

interface HistoryPreviewModalProps {
  entry: HistoryEntry;
  confirming: boolean;
  restoring: boolean;
  restoreButton: ReactNode;
  children: ReactNode;
  onCancel: () => void;
  onConfirm: () => void;
  onClose: () => void;
}

export default function HistoryPreviewModal({
  entry,
  confirming,
  restoring,
  restoreButton,
  children,
  onCancel,
  onConfirm,
  onClose,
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
          {!confirming && restoreButton}
          <ToolbarButton ref={closeRef} onClick={onClose} title="Đóng xem trước" label="Đóng xem trước">
            <X size={16} />
          </ToolbarButton>
        </div>
      </div>
      <div className="history-modal-body">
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
          children
        )}
      </div>
    </Dialog>
  );
}
