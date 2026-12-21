import { Globe2, LockKeyhole, UserPlus } from 'lucide-react';
import type { DocumentAccess, SharedRole } from '../../../../../shared/access';
import Button from '../../../shared/ui/Button';
import FormField from '../../../shared/ui/FormField';
import CopyLinkField from '../../../shared/ui/CopyLinkField';
import FeedbackMessage from '../../../shared/ui/FeedbackMessage';
import { labels, roles } from '../model/presentation';
import { useDocumentSharing } from '../hooks/useDocumentSharing';
import RoleSelect from './RoleSelect';
import ShareMembers from './ShareMembers';
import '../collaboration.css';

export function SharePanel({
  doc,
  access,
  url,
  documentTitle,
}: {
  doc: string;
  access: DocumentAccess;
  url: string;
  documentTitle?: string;
}) {
  const state = useDocumentSharing(doc, access, url);
  const { data, busy } = state;
  const owner = data.role === 'owner';
  const GeneralAccessIcon = data.linkRole ? Globe2 : LockKeyhole;
  return (
    <section className="access-card share-card">
      <header className="collaboration-heading">
        <h2>Chia sẻ tài liệu</h2>
        {documentTitle && <p title={documentTitle}>{documentTitle}</p>}
      </header>
      {state.error && <FeedbackMessage error>{state.error}</FeedbackMessage>}
      {state.notice && <FeedbackMessage>{state.notice}</FeedbackMessage>}
      {owner ? (
        <>
          <form
            className="share-invite-form"
            onSubmit={(event) => {
              event.preventDefault();
              void state.invite();
            }}
          >
            <FormField
              label="Thêm người qua email"
              type="email"
              placeholder="ten@example.com"
              autoComplete="off"
              required
              disabled={busy}
              value={state.email}
              onChange={(event) => state.setEmail(event.target.value)}
            />
            <div className="share-invite-options">
              <RoleSelect
                label="Quyền người nhận"
                value={state.role}
                disabled={busy}
                onChange={(role) => role && state.setRole(role)}
              />
              <Button type="submit" variant="primary" disabled={busy || !state.email.trim()}>
                <UserPlus size={16} aria-hidden="true" />
                {busy ? 'Đang xử lý…' : 'Mời cộng tác'}
              </Button>
            </div>
            <label className="check-field">
              <input
                type="checkbox"
                disabled={busy}
                checked={state.notify}
                onChange={(event) => state.setNotify(event.target.checked)}
              />
              Thông báo cho người nhận
            </label>
          </form>
          {state.invitation && (
            <div className="invitation-result">
              <FeedbackMessage>
                {state.invitation.notification === 'queued'
                  ? `Đã tạo lời mời cho ${state.invitation.email}. Email thông báo đang được gửi.`
                  : `Đã tạo lời mời cho ${state.invitation.email}. Sao chép liên kết để gửi cho người nhận.`}
              </FeedbackMessage>
              <CopyLinkField
                label="Liên kết lời mời"
                value={state.invitation.url}
                buttonLabel="Sao chép lời mời"
              />
            </div>
          )}
          <ShareMembers data={data} busy={busy} onChange={state.changeMember} />
          <section className="share-general">
            <GeneralAccessIcon size={20} aria-hidden="true" />
            <div>
              <h3>Quyền truy cập chung</h3>
              <select
                className="role-select"
                aria-label="Quyền truy cập chung"
                disabled={busy}
                value={data.linkRole ?? ''}
                onChange={(event) =>
                  void state.changeLinkRole((event.target.value || null) as SharedRole | null)
                }
              >
                <option value="">Chỉ người được mời</option>
                {roles.map((role) => (
                  <option key={role} value={role}>
                    Có liên kết: {labels[role]}
                  </option>
                ))}
              </select>
              <p>
                {data.linkRole
                  ? 'Người có liên kết có thể mở tài liệu với quyền đã chọn.'
                  : 'Chỉ người được cấp quyền mới có thể mở tài liệu.'}
              </p>
            </div>
          </section>
        </>
      ) : (
        <p className="share-permission">
          Quyền của bạn <span className="role-badge">{labels[data.role]}</span>
        </p>
      )}
      <footer className="share-footer">
        <CopyLinkField label="Liên kết" value={url} />
      </footer>
    </section>
  );
}
