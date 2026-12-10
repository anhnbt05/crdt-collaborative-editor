import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { AdminDocument } from '../../../../shared/documentAdmin';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { adminDocumentTitle } from './AdminDocumentTable';

export default function DeleteDocumentDialog({ document, busy, error, onClose, onConfirm }: {
  document: AdminDocument; busy: boolean; error: string | null;
  onClose: () => void; onConfirm: (confirmation: string) => void;
}) {
  const { dialogRef, closeRef } = useDialogFocus(() => { if (!busy) onClose(); });
  const [confirmation, setConfirmation] = useState('');
  const expected = document.docId || document.storageKey;
  return createPortal(
    <div className="admin-dialog-backdrop">
      <div className="admin-dialog" ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="admin-delete-title" aria-describedby="admin-delete-description">
        <h2 id="admin-delete-title">Xóa tài liệu này?</h2>
        <p><strong>{adminDocumentTitle(document)}</strong></p>
        <p id="admin-delete-description">Nội dung, lịch sử và ảnh sẽ bị xóa khỏi máy chủ. Liên kết cũ không mở lại được tài liệu. Bản nháp trên thiết bị vẫn được giữ.</p>
        <form onSubmit={(event) => { event.preventDefault(); if (!busy && confirmation === expected) onConfirm(confirmation); }}>
          <label htmlFor="admin-delete-confirmation">Nhập lại ID bên dưới để xác nhận</label>
          <code className="admin-confirmation-id">{expected}</code>
          <input id="admin-delete-confirmation" value={confirmation} onChange={(event) => setConfirmation(event.target.value)}
            autoComplete="off" spellCheck={false} disabled={busy} />
          {error && <p className="admin-error" role="alert">{error}</p>}
          <div className="admin-dialog-actions">
            <button ref={closeRef} className="admin-button" type="button" disabled={busy} onClick={onClose}>Hủy</button>
            <button className="admin-button admin-danger" type="submit" disabled={busy || confirmation !== expected}>{busy ? 'Đang xóa…' : 'Xác nhận xóa'}</button>
          </div>
        </form>
      </div>
    </div>, window.document.body,
  );
}
