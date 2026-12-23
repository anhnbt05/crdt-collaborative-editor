import { Check, FilePenLine, Trash2 } from 'lucide-react';
import Button from '../../../shared/ui/Button';
import type { AiAction } from '../model/actions';
import { useAiAction } from '../hooks/useAiAction';
import '../styles/action-preview.css';

const titles = {
  create: 'Tạo tài liệu',
  update: 'Chỉnh sửa tài liệu',
  delete: 'Xóa tài liệu',
  share: 'Thay đổi quyền truy cập',
};
const statuses = {
  pending: 'Chưa thay đổi tài liệu. Hãy kiểm tra đề xuất trước khi duyệt.',
  busy: 'Đang xử lý…',
  applied: 'Đã áp dụng.',
  cancelled: 'Đã hủy đề xuất.',
  expired: 'Đề xuất đã hết hạn. Hãy yêu cầu trợ lý tạo đề xuất mới.',
  conflict:
    'Tài liệu hoặc quyền truy cập đã thay đổi. Hãy yêu cầu đề xuất mới.',
  failed:
    'Chưa xác nhận được kết quả. Hãy kiểm tra tài liệu trước khi yêu cầu lại.',
};

const roles: Record<string, string> = {
  editor: 'Người chỉnh sửa',
  commenter: 'Người nhận xét',
  viewer: 'Người xem',
};

export default function ActionPreview({
  action,
  disabled,
  onOpen,
  onBusyChange,
}: {
  action: AiAction;
  disabled: boolean;
  onOpen?: (id: string) => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const { status, decide, documentId } = useAiAction(
    action.id,
    action.expires_at,
    onBusyChange,
  );
  const preview = action.preview;
  const destructive = action.kind === 'delete';
  return (
    <aside
      className={`ai-action ${destructive ? 'ai-action--danger' : ''}`}
      aria-label={titles[action.kind]}
    >
      <div className="ai-action-heading">
        {destructive ? <Trash2 size={15} /> : <FilePenLine size={15} />}
        <strong>{titles[action.kind]}</strong>
      </div>
      <p className="ai-action-title">{preview.title}</p>
      {destructive && (
        <p>
          Toàn bộ tài liệu sẽ bị xóa, các phiên cộng tác sẽ đóng. Bạn có chắc
          chắn muốn xóa?
        </p>
      )}
      {preview.next_title && (
        <div className="ai-action-rename">
          <del>{preview.previous_title}</del>
          <span>→ {preview.next_title}</span>
        </div>
      )}
      {preview.before && (
        <div className="ai-action-before">
          <small>Nội dung hiện tại</small>
          <pre>{preview.before}</pre>
        </div>
      )}
      {preview.after !== undefined && preview.after !== null && (
        <div className="ai-action-after">
          <small>
            {preview.append ? 'Nội dung sẽ thêm' : 'Nội dung đề xuất'}
          </small>
          <pre>{preview.after || '(Xóa đoạn này)'}</pre>
        </div>
      )}
      {preview.email && (
        <p>
          {preview.email}:{' '}
          {roles[preview.previous_role ?? ''] || 'Chưa có quyền'} →{' '}
          {roles[preview.next_role ?? ''] || 'Thu hồi quyền'}
        </p>
      )}
      <p role="status" className="ai-action-status">
        {status === 'applied' && <Check size={13} />} {statuses[status]}
      </p>
      {status === 'pending' && (
        <div className="ai-action-buttons">
          <Button
            disabled={disabled}
            variant="ghost"
            onClick={() => void decide(false)}
          >
            Hủy
          </Button>
          <Button
            disabled={disabled}
            variant={destructive ? 'danger' : 'primary'}
            onClick={() => void decide(true)}
          >
            {destructive ? 'Xóa tài liệu' : 'Chấp nhận'}
          </Button>
        </div>
      )}
      {status === 'applied' &&
        action.kind === 'create' &&
        documentId &&
        onOpen && (
          <Button onClick={() => onOpen(documentId)}>Mở tài liệu</Button>
        )}
    </aside>
  );
}
