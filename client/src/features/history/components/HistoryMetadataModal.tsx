import HistoryActionButton from './HistoryActionButton';
import ToolbarButton from '../../../shared/ui/ToolbarButton';
import { useEffect, useRef } from 'react';
import Dialog from '../../../shared/ui/Dialog';
import { Pin, PinOff, X } from 'lucide-react';
import {
  MAX_HISTORY_NAME_LENGTH,
  MAX_PINNED_SNAPSHOTS,
  MAX_UNPINNED_SNAPSHOTS,
  type HistoryMetadataUpdate,
} from '../../../../../shared/historyMetadata';
import { useDialogFocus } from '../../../shared/hooks/useDialogFocus';
import { useHistoryMetadata } from '../hooks/useHistoryMetadata';
import { formatDate, formatTime, type HistoryEntry } from '../model/historyModel';

interface Props {
  docName: string;
  entry: HistoryEntry;
  onUpdated: (result: HistoryMetadataUpdate) => void;
  onClose: () => void;
}

export default function HistoryMetadataModal({ docName, entry, onUpdated, onClose }: Props) {
  const { dialogRef, closeRef } = useDialogFocus(onClose);
  const { base, name, setName, busy, error, notice, confirming, setConfirming, missing, nameLength, update, reload } =
    useHistoryMetadata({ docName, entry, onUpdated });
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (confirming) cancelRef.current?.focus();
  }, [confirming]);

  return (
    <Dialog
      ref={dialogRef}
      className="history-modal history-metadata-modal"
      labelledBy="history-metadata-title"
      backdropClassName="history-modal-backdrop"
      onBackdropClose={onClose}
    >
      <div className="history-modal-header">
        <div className="history-modal-title">
          <strong id="history-metadata-title">Thông tin phiên bản</strong>
          <span>
            {formatTime(base.timestamp)} · {formatDate(base.timestamp)} · {base.id.slice(0, 8)}
          </span>
        </div>
        <ToolbarButton ref={closeRef} label="Đóng thông tin phiên bản" onClick={onClose}>
          <X size={16} />
        </ToolbarButton>
      </div>
      <div className="history-metadata-body">
        <p>Tên và ghim dùng chung cho mọi cộng tác viên. Đặt tên không tự ghim hoặc giữ bản khỏi dọn lịch sử.</p>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void update({ name });
          }}
        >
          <label htmlFor="history-version-name">Tên phiên bản</label>
          <input
            id="history-version-name"
            value={name}
            disabled={busy || missing || confirming}
            onChange={(event) => setName(event.target.value)}
            aria-invalid={nameLength > MAX_HISTORY_NAME_LENGTH}
            aria-describedby="history-name-limit"
          />
          <p id="history-name-limit">
            {nameLength}/{MAX_HISTORY_NAME_LENGTH} ký tự Unicode · Để trống để bỏ tên.
          </p>
          <HistoryActionButton
            type="submit"
            disabled={busy || missing || confirming || nameLength > MAX_HISTORY_NAME_LENGTH}
          >
            Lưu tên phiên bản
          </HistoryActionButton>
        </form>
        <div className="history-metadata-pin">
          <p>
            Tối đa {MAX_PINNED_SNAPSHOTS} bản ghim và {MAX_UNPINNED_SNAPSHOTS} bản không ghim cho mỗi tài liệu.
          </p>
          {!confirming && (
            <HistoryActionButton
              secondary
              disabled={busy || missing}
              onClick={() => void update({ pinned: !base.pinned })}
            >
              {base.pinned ? <PinOff size={14} /> : <Pin size={14} />}
              {base.pinned ? 'Bỏ ghim phiên bản' : 'Ghim phiên bản'}
            </HistoryActionButton>
          )}
          {confirming && (
            <div className="history-metadata-confirm">
              <p role="alert">
                Bản này quá cũ. Bỏ ghim sẽ dọn bản khỏi lịch sử; bạn sẽ không còn xem hoặc khôi phục bản này. Bạn có
                muốn tiếp tục?
              </p>
              <div className="history-modal-actions">
                <HistoryActionButton secondary ref={cancelRef} disabled={busy} onClick={() => setConfirming(false)}>
                  Hủy bỏ ghim
                </HistoryActionButton>
                <HistoryActionButton
                  disabled={busy}
                  onClick={() => void update({ pinned: false, confirmRemoval: true })}
                >
                  Xác nhận bỏ ghim và dọn
                </HistoryActionButton>
              </div>
            </div>
          )}
        </div>
        {busy && <p role="status">Đang xử lý…</p>}
        {notice && <p role="status">{notice}</p>}
        {error && (
          <p className="history-error" role="alert">
            {error}
          </p>
        )}
        <HistoryActionButton secondary disabled={busy || missing} onClick={() => void reload()}>
          Tải lại metadata
        </HistoryActionButton>
      </div>
    </Dialog>
  );
}
