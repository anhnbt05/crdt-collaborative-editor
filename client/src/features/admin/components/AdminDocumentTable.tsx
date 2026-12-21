import type { AdminDocument } from '../../../../../shared/documentAdmin';
import { FileText, Trash2 } from 'lucide-react';
import Button from '../../../shared/ui/Button';
import { adminDocumentTitle } from '../model/documentPresentation';

const dateFormat = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
const numberFormat = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });
const date = (time: number | null) =>
  time === null ? 'Không rõ (tài liệu cũ)' : dateFormat.format(time);

export default function AdminDocumentTable({
  documents,
  busy,
  onDelete,
}: {
  documents: AdminDocument[];
  busy: boolean;
  onDelete: (document: AdminDocument) => void;
}) {
  return (
    <div className="admin-table-scroll" role="region" aria-label="Danh sách tài liệu" tabIndex={0}>
      <table className="admin-table">
        <thead>
          <tr>
            <th scope="col">Tài liệu</th>
            <th scope="col">Người sở hữu</th>
            <th scope="col">ID tài liệu</th>
            <th scope="col">Thời gian</th>
            <th scope="col" className="admin-numeric admin-centered">
              Người đang mở
            </th>
            <th scope="col" className="admin-numeric admin-centered">
              Nội dung đã lưu
            </th>
            <th scope="col" className="admin-centered">Trạng thái</th>
            <th scope="col" className="admin-centered">Thao tác</th>
          </tr>
        </thead>
        <tbody>
          {documents.map((document) => (
            <tr key={document.storageKey} data-document-key={document.storageKey}>
              <td className="admin-document-name">{adminDocumentTitle(document)}</td>
              <td>
                {document.owner ? (
                  <>
                    <strong>{document.owner.name}</strong>
                    <small>{document.owner.email}</small>
                  </>
                ) : (
                  <small>Không rõ (tài liệu cũ)</small>
                )}
              </td>
              <td>
                <code>{document.docId || document.storageKey}</code>
                {!document.docId && <small>Mã lưu trữ của tài liệu cũ</small>}
              </td>
              <td>
                <small>Tạo: {date(document.createdAt)}</small>
                <small>Cập nhật: {date(document.updatedAt)}</small>
              </td>
              <td className="admin-numeric admin-centered">{document.connectedUsers}</td>
              <td className="admin-numeric admin-centered">
                {document.stateBytes < 1024
                  ? `${document.stateBytes} B`
                  : `${numberFormat.format(document.stateBytes / 1024)} KiB`}
              </td>
              <td className="admin-centered">
                <span
                  className={`admin-status ${document.deletedAt === null ? 'is-active' : document.purgedAt === null ? 'is-pending' : 'is-deleted'}`}
                >
                  {document.deletedAt === null
                    ? 'Đang còn'
                    : document.purgedAt === null
                      ? 'Chờ dọn file'
                      : 'Đã xóa'}
                </span>
              </td>
              <td className="admin-centered">
                {(document.deletedAt === null || document.purgedAt === null) && (
                  <Button variant="danger" disabled={busy} onClick={() => onDelete(document)}>
                    <Trash2 size={14} aria-hidden="true" />
                    {document.deletedAt === null ? 'Xóa tài liệu' : 'Dọn file còn lại'}
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {documents.length === 0 && (
        <div className="admin-empty">
          <FileText size={28} strokeWidth={1.5} aria-hidden="true" />
          <p>Không có tài liệu phù hợp.</p>
        </div>
      )}
    </div>
  );
}
