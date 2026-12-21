import type { DocumentAccess, SharedRole } from '../../../../../shared/access';
import Avatar from '../../../shared/ui/Avatar';
import Button from '../../../shared/ui/Button';
import RoleSelect from './RoleSelect';
import { labels } from '../model/presentation';

const deliveries = {
  pending: 'Chờ gửi email',
  sending: 'Đang gửi email',
  sent: 'Đã gửi email',
  failed: 'Email chưa gửi được. Bạn có thể tạo lại lời mời.',
  disabled: 'Không gửi email',
};
export default function ShareMembers({
  data,
  busy,
  onChange,
}: {
  data: DocumentAccess;
  busy: boolean;
  onChange: (email: string, role: SharedRole | null) => Promise<boolean>;
}) {
  return (
    <section className="share-members" aria-label="Người có quyền truy cập">
      <h3>Người có quyền truy cập</h3>
      <ul className="share-people">
        {data.owner && (
          <li>
            <Avatar name={data.owner.name} />
            <div className="share-person">
              <strong>{data.owner.name}</strong>
              <small>{data.owner.username ? `@${data.owner.username}` : data.owner.email}</small>
            </div>
            <span className="role-badge">Chủ sở hữu</span>
          </li>
        )}
        {data.collaborators?.map(({ account, role }) => (
          <li key={account.id}>
            <Avatar name={account.name} />
            <div className="share-person">
              <strong>{account.name}</strong>
              <small>{account.email}</small>
            </div>
            <RoleSelect
              value={role}
              label={`Quyền của ${account.email}`}
              allowRemove
              disabled={busy}
              onChange={(role) => void onChange(account.email, role)}
            />
          </li>
        ))}
      </ul>
      {!!data.invitations?.length && (
        <>
          <h3 className="share-pending-title">
            Đang chờ xác nhận <span>{data.invitations.length}</span>
          </h3>
          <ul className="share-people share-pending">
            {data.invitations.map((invitation) => (
              <li key={invitation.email}>
                <Avatar name={invitation.email} />
                <div className="share-person">
                  <strong>{invitation.email}</strong>
                  <small>
                    {labels[invitation.role]}
                    {invitation.delivery ? ` / ${deliveries[invitation.delivery]}` : ''}
                  </small>
                </div>
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void onChange(invitation.email, null)}
                >
                  Hủy lời mời
                </Button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
