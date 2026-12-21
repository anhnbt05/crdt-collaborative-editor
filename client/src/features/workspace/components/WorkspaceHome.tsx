import { useState } from 'react';
import {
  Bell,
  Check,
  FileText,
  FolderOpen,
  Inbox,
  LayoutGrid,
  Mail,
  Plus,
  Search,
  Settings2,
  Users,
  X,
} from 'lucide-react';
import Button from '../../../shared/ui/Button';
import Pagination from '../../../shared/ui/Pagination';
import Dialog from '../../../shared/ui/Dialog';
import EmptyState from '../../../shared/ui/EmptyState';
import FeedbackMessage from '../../../shared/ui/FeedbackMessage';
import LoadingStatus from '../../../shared/components/LoadingStatus';
import DocumentActions from '../../../shared/components/DocumentActions';
import { useDialogFocus } from '../../../shared/hooks/useDialogFocus';
import { usePersonalWorkspace, type WorkspaceSection } from '../hooks/usePersonalWorkspace';
import WorkspaceAppearance from './WorkspaceAppearance';
import WorkspaceDocumentCard from './WorkspaceDocumentCard';
import RenameDocumentDialog from './RenameDocumentDialog';
import type { WorkspaceDocument } from '../../../../../shared/workspace';
import { labels } from '../../access/model/presentation';
import '../workspace.css';

const sections: {
  id: WorkspaceSection;
  label: string;
  icon: typeof FileText;
}[] = [
  { id: 'mine', label: 'Tài liệu của tôi', icon: LayoutGrid },
  { id: 'shared', label: 'Được chia sẻ', icon: Users },
  { id: 'invitations', label: 'Lời mời', icon: Inbox },
  { id: 'notifications', label: 'Thông báo', icon: Bell },
  { id: 'settings', label: 'Cài đặt workspace', icon: Settings2 },
];
export default function WorkspaceHome({
  onOpen,
  onShare,
}: {
  onOpen: (id: string, title?: string, invitation?: string) => void;
  onShare: (id: string, title: string) => void;
}) {
  const state = usePersonalWorkspace();
  const [dialog, setDialog] = useState<'create' | 'open' | WorkspaceDocument | null>(null);
  const [rename, setRename] = useState<WorkspaceDocument | null>(null);
  const { dialogRef, closeRef } = useDialogFocus(() => {
    if (!state.busy) setDialog(null);
  }, !!dialog);
  if (state.isPending) return <LoadingStatus>Đang mở workspace của bạn…</LoadingStatus>;
  if (!state.data)
    return (
      <div className="workspace-load-error">
        <EmptyState icon={<FolderOpen size={30} />} title="Chưa tải được workspace">
          <p>Kiểm tra kết nối và thử lại.</p>
          <Button onClick={() => void state.refetch()}>Thử lại</Button>
          <DocumentActions docName="" initialMode="open" onOpen={onOpen} />
        </EmptyState>
      </div>
    );
  const { workspace, invitations, notifications } = state.data;
  const unread = notifications.filter((n) => !n.read).length;
  const personal = state.section === 'mine' || state.section === 'shared';
  const title = sections.find((s) => s.id === state.section)!.label;
  return (
    <div
      className={`workspace-home workspace-bg-${workspace.background}`}
      style={
        workspace.backgroundImage
          ? { backgroundImage: `url("${workspace.backgroundImage}")` }
          : undefined
      }
    >
      <aside className="workspace-sidebar">
        <div className="workspace-identity">
          <span className="workspace-avatar" aria-hidden="true">
            {workspace.name.charAt(0).toLocaleUpperCase('vi')}
          </span>
          <div>
            <strong>{workspace.name}</strong>
          </div>
        </div>
        <Button className="workspace-create" variant="primary" onClick={() => setDialog('create')}>
          <Plus size={17} aria-hidden="true" />
          Tạo tài liệu
        </Button>
        <nav aria-label="Workspace">
          {sections.map(({ id, icon: Icon, label }) => (
            <Button
              key={id}
              variant="ghost"
              className={
                state.section === id ? 'workspace-nav-item is-active' : 'workspace-nav-item'
              }
              aria-current={state.section === id ? 'page' : undefined}
              onClick={() => state.setSection(id)}
            >
              <Icon size={18} aria-hidden="true" />
              <span>{label}</span>
              {id === 'invitations' && invitations.length > 0 && (
                <span className="workspace-count">{invitations.length}</span>
              )}
              {id === 'notifications' && unread > 0 && (
                <span className="workspace-count">{unread}</span>
              )}
            </Button>
          ))}
        </nav>
        <div className="workspace-sidebar-footer">
          <Button variant="ghost" onClick={() => setDialog('open')}>
            <FolderOpen size={16} aria-hidden="true" />
            Mở bằng liên kết
          </Button>
        </div>
      </aside>
      <section className="workspace-content" aria-label={title}>
        <header className="workspace-page-heading">
          <div>
            <h1>{title}</h1>
            {state.section === 'notifications' && (
              <p className="workspace-page-description">
                Lời mời cộng tác tài liệu được gửi đến bạn.
              </p>
            )}
          </div>
          {personal && (
            <Button variant="primary" onClick={() => setDialog('create')}>
              <Plus size={17} aria-hidden="true" />
              Tài liệu mới
            </Button>
          )}
          {state.section === 'notifications' && unread > 0 && (
            <Button
              className="workspace-read-notifications"
              variant="ghost"
              disabled={state.busy}
              onClick={() => void state.markRead()}
            >
              <Check size={16} aria-hidden="true" />
              Đánh dấu tất cả đã đọc
            </Button>
          )}
        </header>
        {(state.error || state.notice) && (
          <div className="workspace-feedback">
            {state.error && <FeedbackMessage error>{state.error}</FeedbackMessage>}
            {state.notice && (
              <FeedbackMessage durationMs={state.noticeDuration}>{state.notice}</FeedbackMessage>
            )}
          </div>
        )}
        {personal && (
          <>
            <div className="workspace-toolbar">
              <label className="workspace-search">
                <Search size={18} aria-hidden="true" />
                <input
                  aria-label="Tìm tài liệu"
                  placeholder="Tìm một trang viết…"
                  value={state.search}
                  onChange={(e) => state.setSearch(e.target.value)}
                />
              </label>
              <select
                aria-label="Sắp xếp tài liệu"
                value={state.sort}
                onChange={(e) => state.setSort(e.target.value as 'recent' | 'name')}
              >
                <option value="recent">Mới cập nhật</option>
                <option value="name">Tên A–Z</option>
              </select>
            </div>
            {state.documentsLoading ? (
              <LoadingStatus>Đang tải tài liệu…</LoadingStatus>
            ) : state.documents.length ? (
              <div className="workspace-document-grid">
                {state.documents.map((document) => (
                  <WorkspaceDocumentCard
                    key={document.id}
                    document={document}
                    onOpen={() => onOpen(document.id, document.title)}
                    onShare={() => onShare(document.id, document.title)}
                    onDelete={() => setDialog(document)}
                    onRename={() => setRename(document)}
                  />
                ))}
              </div>
            ) : (
              <EmptyState
                icon={<FileText size={32} strokeWidth={1.3} />}
                title={
                  state.search
                    ? 'Chưa tìm thấy tài liệu'
                    : state.section === 'mine'
                      ? 'Bắt đầu từ một trang trắng'
                      : 'Cùng viết trang đầu tiên'
                }
              >
                <p>
                  {state.search
                    ? 'Thử một tên khác hoặc xóa bộ lọc tìm kiếm.'
                    : state.section === 'mine'
                      ? 'Tạo tài liệu đầu tiên và dành chỗ cho ý tưởng của bạn.'
                      : 'Tài liệu bạn được mời cộng tác sẽ xuất hiện ở đây.'}
                </p>
                {state.section === 'mine' && !state.search && (
                  <Button variant="primary" onClick={() => setDialog('create')}>
                    <Plus size={16} aria-hidden="true" />
                    Tạo tài liệu đầu tiên
                  </Button>
                )}
              </EmptyState>
            )}
            {(state.page > 1 || state.hasNextPage) && (
              <Pagination
                page={state.page}
                pageSize={20}
                hasNextPage={state.hasNextPage}
                busy={state.paging || state.busy}
                label="Phân trang tài liệu"
                onPageChange={state.changePage}
              />
            )}
          </>
        )}
        {state.section === 'invitations' &&
          (invitations.length ? (
            <div className="workspace-invitation-list">
              {invitations.map((invitation) => (
                <article className="workspace-invitation" key={invitation.id}>
                  <span className="workspace-list-icon">
                    <Mail size={21} aria-hidden="true" />
                  </span>
                  <div>
                    <h2>{invitation.title}</h2>
                    <p>{invitation.sender} mời bạn cộng tác</p>
                    <span className="role-badge">{labels[invitation.role]}</span>
                  </div>
                  <div className="workspace-row-actions">
                    <Button
                      disabled={state.busy}
                      variant="ghost"
                      onClick={() => void state.answer(invitation.id, false)}
                    >
                      Từ chối
                    </Button>
                    <Button
                      disabled={state.busy}
                      variant="primary"
                      onClick={() => void state.answer(invitation.id, true)}
                    >
                      <Check size={16} aria-hidden="true" />
                      Chấp nhận
                    </Button>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <EmptyState icon={<Inbox size={30} />} title="Chưa có lời mời mới">
              <p>Lời mời gửi đến email đã xác minh của bạn sẽ xuất hiện ở đây.</p>
            </EmptyState>
          ))}
        {state.section === 'notifications' && (
          <>
            {notifications.length ? (
              <div className="workspace-invitation-list">
                {notifications.map((n) => (
                  <article
                    key={n.id}
                    className={`workspace-invitation ${n.read ? '' : 'is-unread'}`}
                  >
                    <span className="workspace-list-icon">
                      <Bell size={20} aria-hidden="true" />
                    </span>
                    <div className="workspace-notification-copy">
                      <h2>{n.title}</h2>
                      <small>{new Date(n.createdAt).toLocaleDateString('vi')}</small>
                    </div>
                    {invitations.some((invitation) => invitation.documentId === n.documentId) && (
                      <Button variant="ghost" onClick={() => state.setSection('invitations')}>
                        Xem lời mời
                      </Button>
                    )}
                  </article>
                ))}
              </div>
            ) : (
              <EmptyState icon={<Bell size={30} />} title="Chưa có thông báo">
                <p>Thông báo xuất hiện khi người mời cộng tác bật gửi thông báo.</p>
              </EmptyState>
            )}
          </>
        )}
        {state.section === 'settings' && (
          <WorkspaceAppearance
            key={`${workspace.id}:${workspace.revision}`}
            value={workspace}
            busy={state.busy}
            onSave={state.save}
          />
        )}
      </section>
      {rename && (
        <RenameDocumentDialog
          key={rename.id}
          document={rename}
          busy={state.busy}
          error={state.error}
          onSave={state.rename}
          onClose={() => setRename(null)}
        />
      )}
      {dialog && (
        <Dialog
          ref={dialogRef}
          labelledBy="workspace-dialog-title"
          backdropClassName="access-overlay"
          className="access-dialog workspace-dialog"
          onBackdropClose={() => {
            if (!state.busy) setDialog(null);
          }}
        >
          <Button
            ref={closeRef}
            className="workspace-dialog-close"
            variant="ghost"
            iconOnly
            aria-label="Đóng"
            disabled={state.busy}
            onClick={() => setDialog(null)}
          >
            <X size={20} />
          </Button>
          <h2 id="workspace-dialog-title">
            {typeof dialog === 'string'
              ? dialog === 'create'
                ? 'Tạo tài liệu'
                : 'Mở tài liệu'
              : 'Xóa tài liệu này?'}
          </h2>
          {state.error && (
            <p role="alert" className="form-error">
              {state.error}
            </p>
          )}
          {typeof dialog === 'string' ? (
            <DocumentActions key={dialog} docName="" initialMode={dialog} onOpen={onOpen} />
          ) : (
            <>
              <p>
                “{dialog.title}” cùng lịch sử và ảnh trên máy chủ sẽ bị xóa. Người cộng tác sẽ mất
                quyền truy cập. Bản sao lưu trên thiết bị vẫn được giữ.
              </p>
              <div className="workspace-row-actions">
                <Button disabled={state.busy} onClick={() => setDialog(null)}>
                  Giữ tài liệu
                </Button>
                <Button
                  variant="danger"
                  disabled={state.busy}
                  onClick={async () => {
                    if (await state.remove(dialog.id)) setDialog(null);
                  }}
                >
                  {state.busy ? 'Đang xóa…' : 'Xóa tài liệu'}
                </Button>
              </div>
            </>
          )}
        </Dialog>
      )}
    </div>
  );
}
