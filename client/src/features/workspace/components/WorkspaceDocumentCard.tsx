import { ArrowUpRight, FileText, Pencil, Share2, Trash2 } from 'lucide-react';
import type { WorkspaceDocument } from '../../../../../shared/workspace';
import Button from '../../../shared/ui/Button';
import { labels } from '../../access/model/presentation';

const updatedAtFormat = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

export default function WorkspaceDocumentCard({
  document,
  onOpen,
  onShare,
  onDelete,
  onRename,
}: {
  document: WorkspaceDocument;
  onOpen: () => void;
  onShare: () => void;
  onDelete: () => void;
  onRename: () => void;
}) {
  return (
    <article className="workspace-document-card">
      <Button
        variant="unstyled"
        className="workspace-document-open"
        onClick={onOpen}
        aria-label={`Mở ${document.title}`}
      >
        <span className="document-card-preview" aria-hidden="true">
          <span className="document-preview-sheet">
            <FileText size={28} strokeWidth={1.2} />
            <span />
            <span />
            <span />
          </span>
        </span>
        <span className="document-card-title">{document.title}</span>
        <ArrowUpRight size={16} className="document-card-arrow" aria-hidden="true" />
      </Button>
      <div className="document-card-metadata">
        <time dateTime={new Date(document.updatedAt).toISOString()} title="Cập nhật gần nhất">
          {updatedAtFormat.format(document.updatedAt)}
        </time>
        {document.role !== 'owner' && <span className="role-badge">{labels[document.role]}</span>}
      </div>
      <div className="document-card-actions">
        {document.role !== 'owner' && (
          <small title={document.ownerName}>{document.ownerName}</small>
        )}
        <Button
          variant="ghost"
          iconOnly
          title="Chia sẻ"
          aria-label={`Chia sẻ ${document.title}`}
          onClick={onShare}
        >
          <Share2 size={16} />
        </Button>
        {(document.role === 'owner' || document.role === 'editor') && (
          <Button
            variant="ghost"
            iconOnly
            aria-label={`Đổi tên ${document.title}`}
            title="Đổi tên"
            onClick={onRename}
          >
            <Pencil size={16} />
          </Button>
        )}
        {document.role === 'owner' && (
          <Button
            variant="ghost"
            iconOnly
            title="Xóa tài liệu"
            className="document-card-delete"
            aria-label={`Xóa ${document.title}`}
            onClick={onDelete}
          >
            <Trash2 size={16} />
          </Button>
        )}
      </div>
    </article>
  );
}
