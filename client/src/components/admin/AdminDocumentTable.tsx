import type { AdminDocument } from '../../../../shared/documentAdmin';

const dateFormat = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
const numberFormat = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });
const date = (time: number | null) => time === null ? 'Không rõ (tài liệu cũ)' : dateFormat.format(time);

export function adminDocumentTitle(document: AdminDocument): string {
  return document.deletedAt !== null ? 'Tài liệu đã xóa' : document.title || document.docId || 'Tài liệu cũ chưa rõ ID';
}

export default function AdminDocumentTable({ documents, busy, onDelete }: {
  documents: AdminDocument[]; busy: boolean; onDelete: (document: AdminDocument) => void;
}) {
  return (
    <div className="admin-table-scroll" role="region" aria-label="Danh sách tài liệu" tabIndex={0}>
      <table className="admin-table">
        <thead><tr><th>Tài liệu</th><th>ID tài liệu</th><th>Thời gian</th><th>Người đang mở</th><th>Nội dung đã lưu</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
        <tbody>{documents.map((document) => (
          <tr key={document.storageKey} data-document-key={document.storageKey}>
            <td>{adminDocumentTitle(document)}</td>
            <td><code>{document.docId || document.storageKey}</code>{!document.docId && <small>Mã lưu trữ của tài liệu cũ</small>}</td>
            <td><small>Tạo: {date(document.createdAt)}</small><small>Cập nhật: {date(document.updatedAt)}</small></td>
            <td>{document.connectedUsers}</td>
            <td>{document.stateBytes < 1024 ? `${document.stateBytes} B` : `${numberFormat.format(document.stateBytes / 1024)} KiB`}</td>
            <td>{document.deletedAt === null ? 'Đang còn' : document.purgedAt === null ? 'Chờ dọn file' : 'Đã xóa'}</td>
            <td>{(document.deletedAt === null || document.purgedAt === null) && (
              <button className="admin-button admin-danger" type="button" disabled={busy} onClick={() => onDelete(document)}>
                {document.deletedAt === null ? 'Xóa tài liệu' : 'Dọn file còn lại'}
              </button>
            )}</td>
          </tr>
        ))}</tbody>
      </table>
      {documents.length === 0 && <p className="admin-empty">Không có tài liệu phù hợp.</p>}
    </div>
  );
}
