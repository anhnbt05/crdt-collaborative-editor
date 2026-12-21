import { Trash2, Users } from 'lucide-react';
import type { AdminUser } from '../../../../../shared/documentAdmin';
import Button from '../../../shared/ui/Button';

export default function AdminUserTable({
  users,
  currentUserId,
  busy,
  onDelete,
  onFilterDocuments,
}: {
  users: AdminUser[];
  currentUserId?: string;
  busy: boolean;
  onDelete: (user: AdminUser) => void;
  onFilterDocuments: (user: AdminUser) => void;
}) {
  return (
    <div
      className="admin-table-scroll"
      role="region"
      aria-label="Danh sách người dùng"
      tabIndex={0}
    >
      <table className="admin-table">
        <thead>
          <tr>
            <th scope="col">Người dùng</th>
            <th scope="col">Email</th>
            <th scope="col" className="admin-numeric admin-centered">
              Tài liệu sở hữu
            </th>
            <th scope="col" className="admin-numeric admin-centered">
              Đang cộng tác
            </th>
            <th scope="col" className="admin-numeric admin-centered">
              Phiên đăng nhập
            </th>
            <th scope="col" className="admin-centered">
              Thao tác
            </th>
          </tr>
        </thead>
        <tbody>
          {users.map((user) => (
            <tr key={user.id} data-user-id={user.id}>
              <td className="admin-document-name">
                {user.name}{' '}
                {user.systemRole === 'admin' && <span className="role-badge">Admin</span>}
              </td>
              <td>{user.username ? `@${user.username}` : user.email}</td>
              <td className="admin-numeric admin-centered">
                {user.ownedDocuments > 0 ? (
                  <Button
                    variant="unstyled"
                    type="button"
                    className="admin-link-button"
                    onClick={() => onFilterDocuments(user)}
                    title={`Xem tài liệu của ${user.name}`}
                  >
                    {user.ownedDocuments}
                  </Button>
                ) : (
                  user.ownedDocuments
                )}
              </td>
              <td className="admin-numeric admin-centered">{user.collaboratingDocuments}</td>
              <td className="admin-numeric admin-centered">{user.activeSessions}</td>
              <td className="admin-centered">
                <Button
                  variant="danger"
                  disabled={busy || user.id === currentUserId}
                  onClick={() => onDelete(user)}
                >
                  <Trash2 size={14} aria-hidden="true" />
                  Xóa
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {users.length === 0 && (
        <div className="admin-empty">
          <Users size={28} strokeWidth={1.5} aria-hidden="true" />
          <p>Không có người dùng phù hợp.</p>
        </div>
      )}
    </div>
  );
}
