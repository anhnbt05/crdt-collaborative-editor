import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { RotateCcw, X } from 'lucide-react';
import HistoryPreviewFrame from './HistoryPreviewFrame';
import { formatDate, formatTime, type HistoryEntry } from './historyModel';
import { EditorFontId } from '../../document/fonts';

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

export default function HistoryPreviewModal({ entry, html, fontId, restoring, confirming, error, reviewRequired, onReview, onCancel, onConfirm, onClose, onRestore }: HistoryPreviewModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
      if (event.key !== 'Tab') return;

      const buttons = [...(dialogRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
      const first = buttons[0];
      const last = buttons.at(-1);
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      previousFocus?.focus();
    };
  }, [onClose]);

  useEffect(() => { (confirming ? cancelRef : closeRef).current?.focus(); }, [confirming]);

  return createPortal(
    <div className="history-modal-backdrop" role="presentation"
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div ref={dialogRef} className="history-modal" role="dialog" aria-modal="true" aria-labelledby="history-modal-title">
        <div className="history-modal-header">
          <div className="history-modal-title">
            <strong id="history-modal-title">{confirming ? 'Xác nhận khôi phục' : 'Bản xem trước · Chỉ đọc'} — {formatTime(entry.timestamp)} ngày {formatDate(entry.timestamp)}</strong>
            <span className="history-modal-meta">
              <span>{entry.authors.join(', ') || 'Người dùng không rõ'}</span>
              <span>{(entry.size / 1024).toFixed(1)} KB</span>
            </span>
          </div>
          <div className="history-modal-actions">
            {!confirming && <button type="button" className="history-restore-btn is-compact" onClick={onRestore} disabled={restoring || reviewRequired}>
              <RotateCcw size={13} /> {restoring ? 'Đang khôi phục...' : 'Khôi phục phiên bản này'}
            </button>}
            <button ref={closeRef} type="button" className="toolbar-btn" onClick={onClose}
              title="Đóng xem trước" aria-label="Đóng xem trước">
              <X size={16} />
            </button>
          </div>
        </div>
        <div className="history-modal-body">
          {error && <p className="history-error" role="alert">{error}</p>}
          {reviewRequired && <button type="button" className="history-restore-btn" onClick={onReview}>Xem lại thay đổi</button>}
          {confirming ? <div className="history-confirm">
            <p>Nội dung và định dạng chung sẽ được thay bằng phiên bản đã chọn. Thao tác này ảnh hưởng tới tất cả người đang cùng sửa tài liệu.</p>
            <p>Bản ngay trước khôi phục sẽ được giữ trong lịch sử. Những bản nháp chưa đồng bộ sẽ được giữ riêng để sao lưu.</p>
            <div className="history-modal-actions">
              <button ref={cancelRef} type="button" className="history-restore-btn" onClick={onCancel} disabled={restoring}>Hủy khôi phục</button>
              <button type="button" className="history-restore-btn" onClick={onConfirm} disabled={restoring}>{restoring ? 'Đang khôi phục...' : 'Xác nhận khôi phục'}</button>
            </div>
          </div> : <div className="history-modal-paper">
            <HistoryPreviewFrame html={html} fontId={fontId} expanded title="Xem toàn trang phiên bản đã chọn" />
          </div>}
        </div>
      </div>
    </div>,
    document.body,
  );
}
