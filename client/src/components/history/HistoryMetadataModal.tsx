import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Pin, PinOff, X } from 'lucide-react';
import { MAX_HISTORY_NAME_LENGTH, MAX_PINNED_SNAPSHOTS, type HistoryMetadataUpdate } from '../../../../shared/historyMetadata';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { formatDate, formatTime, type HistoryEntry } from './historyModel';

interface Props {
  docName: string;
  entry: HistoryEntry;
  onUpdated: (result: HistoryMetadataUpdate) => void;
  onClose: () => void;
}

const errors: Record<string, string> = {
  'invalid-metadata': 'Tên phải là một dòng, tối đa 80 ký tự Unicode. Hãy kiểm tra và thử lại.',
  'metadata-conflict': 'Thông tin phiên bản đã được người khác thay đổi. Hãy tải lại metadata và xem lại trước khi lưu.',
  'metadata-version-exhausted': 'Không thể cập nhật phiên bản này. Hãy tải lại lịch sử.',
  'pin-limit-reached': 'Đã đủ 20 bản ghim trong tài liệu. Hãy bỏ ghim một bản khác trước.',
  'snapshot-not-found': 'Phiên bản này đã hết hạn hoặc không còn tồn tại.',
};

export default function HistoryMetadataModal({ docName, entry, onUpdated, onClose }: Props) {
  const { dialogRef, closeRef } = useDialogFocus(onClose);
  const [base, setBase] = useState(entry);
  const [name, setName] = useState(entry.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [missing, setMissing] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => { if (confirming) cancelRef.current?.focus(); }, [confirming]);
  const nameLength = [...name.trim()].length;

  const update = async (patch: { name?: string; pinned?: boolean; confirmRemoval?: boolean }) => {
    if (busy || missing) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch('/api/history/metadata', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
        body: JSON.stringify({ docName, id: base.id, metadataVersion: base.metadataVersion, ...patch }),
      });
      const data = await response.json() as Partial<HistoryMetadataUpdate> & { applied?: boolean; error?: string };
      if (controller.signal.aborted) return;
      if (data.error === 'unpin-confirmation-required') { setConfirming(true); return; }
      if (!response.ok || !data.applied || data.entry === undefined) {
        if (response.status === 404) setMissing(true);
        throw new Error(errors[data.error ?? ''] ?? 'Không lưu được thông tin phiên bản. Hãy kiểm tra kết nối và thử lại; nếu chưa rõ kết quả, hãy tải lại metadata.');
      }
      onUpdated({ entry: data.entry, cleanupFailed: data.cleanupFailed });
      setConfirming(false);
      if (data.entry) {
        setBase({ ...base, ...data.entry });
        if (patch.name !== undefined) setName(data.entry.name);
      } else setMissing(true);
      setNotice(data.cleanupFailed
        ? 'Metadata đã được lưu, nhưng chưa dọn hết file cũ. Hãy kiểm tra lịch sử; không cần lặp lại thao tác bỏ ghim.'
        : !data.entry ? 'Đã bỏ ghim. Phiên bản đã được dọn khỏi lịch sử.'
        : patch.name !== undefined ? 'Đã lưu tên phiên bản.'
        : data.entry.pinned ? 'Đã ghim phiên bản.' : 'Đã bỏ ghim phiên bản.');
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Không lưu được thông tin phiên bản.');
    } finally { if (!controller.signal.aborted) setBusy(false); }
  };

  const reload = async () => {
    if (busy) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`/api/history?${new URLSearchParams({ doc: docName })}`, { signal: controller.signal });
      if (!response.ok) throw new Error('Không tải được metadata. Hãy kiểm tra kết nối và thử lại.');
      const entries = await response.json() as HistoryEntry[];
      if (controller.signal.aborted) return;
      const current = entries.find((item) => item.id === base.id);
      if (!current) { setMissing(true); throw new Error(errors['snapshot-not-found']); }
      onUpdated({ entry: current });
      setName((draft) => draft === base.name ? current.name : draft);
      setBase(current);
      setConfirming(false);
      setNotice('Đã tải lại metadata. Hãy xem lại bản nhập trước khi lưu.');
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Không tải được metadata.');
    } finally { if (!controller.signal.aborted) setBusy(false); }
  };

  return createPortal(
    <div className="history-modal-backdrop" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div ref={dialogRef} className="history-modal history-metadata-modal" role="dialog" aria-modal="true" aria-labelledby="history-metadata-title">
        <div className="history-modal-header">
          <div className="history-modal-title"><strong id="history-metadata-title">Thông tin phiên bản</strong><span>{formatTime(base.timestamp)} · {formatDate(base.timestamp)} · {base.id.slice(0, 8)}</span></div>
          <button ref={closeRef} type="button" className="toolbar-btn" aria-label="Đóng thông tin phiên bản" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="history-metadata-body">
          <p>Tên và ghim dùng chung cho mọi cộng tác viên. Đặt tên không tự ghim hoặc giữ bản khỏi dọn lịch sử.</p>
          <form onSubmit={(event) => { event.preventDefault(); void update({ name }); }}>
            <label htmlFor="history-version-name">Tên phiên bản</label>
            <input id="history-version-name" value={name} disabled={busy || missing || confirming} onChange={(event) => setName(event.target.value)} aria-invalid={nameLength > MAX_HISTORY_NAME_LENGTH} aria-describedby="history-name-limit" />
            <p id="history-name-limit">{nameLength}/{MAX_HISTORY_NAME_LENGTH} ký tự Unicode · Để trống để bỏ tên.</p>
            <button type="submit" className="history-restore-btn" disabled={busy || missing || confirming || nameLength > MAX_HISTORY_NAME_LENGTH}>Lưu tên phiên bản</button>
          </form>
          <div className="history-metadata-pin">
            <p>Tối đa {MAX_PINNED_SNAPSHOTS} bản ghim và 200 bản không ghim cho mỗi tài liệu.</p>
            {!confirming && <button type="button" className="history-restore-btn history-compare-btn" disabled={busy || missing} onClick={() => void update({ pinned: !base.pinned })}>
              {base.pinned ? <PinOff size={14} /> : <Pin size={14} />}{base.pinned ? 'Bỏ ghim phiên bản' : 'Ghim phiên bản'}
            </button>}
            {confirming && <div className="history-metadata-confirm">
              <p role="alert">Bản này quá cũ. Bỏ ghim sẽ dọn bản khỏi lịch sử; bạn sẽ không còn xem hoặc khôi phục bản này. Bạn có muốn tiếp tục?</p>
              <div className="history-modal-actions">
                <button ref={cancelRef} type="button" className="history-restore-btn history-compare-btn" disabled={busy} onClick={() => setConfirming(false)}>Hủy bỏ ghim</button>
                <button type="button" className="history-restore-btn" disabled={busy} onClick={() => void update({ pinned: false, confirmRemoval: true })}>Xác nhận bỏ ghim và dọn</button>
              </div>
            </div>}
          </div>
          {busy && <p role="status">Đang xử lý…</p>}
          {notice && <p role="status">{notice}</p>}
          {error && <p className="history-error" role="alert">{error}</p>}
          <button type="button" className="history-restore-btn history-compare-btn" disabled={busy || missing} onClick={() => void reload()}>Tải lại metadata</button>
        </div>
      </div>
    </div>, document.body,
  );
}
