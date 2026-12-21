import { KeyRound, LogOut, Trash2, Users } from 'lucide-react';
import type { AdminUser } from '../../../../../shared/documentAdmin';
import Button from '../../../shared/ui/Button';

export default function AdminUserTable({
  users,
  currentUserId,
  busy,
  onEdit,
  onRevokeSessions,
  onDelete,
  onFilterDocuments,
}: {
  users: AdminUser[];
  currentUserId?: string;
  busy: boolean;
  onEdit: (user: AdminUser) => void;
  onRevokeSessions: (user: AdminUser) => void;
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
            <th scope="col" className="admin-numeric">
              Tài liệu sở hữu
            </th>
            <th scope="col" className="admin-numeric">
              Đang cộng tác
            </th>
            <th scope="col" className="admin-numeric">
              Phiên đăng nhập
            </th>
            <th scope="col">Thao tác</th>
          </tr>
        </thead>
        <tbody>
          {users.map((user) => (
            <tr key={user.id} data-user-id={user.id}>
              <td className="admin-document-name">
                {user.name}{' '}
                {user.systemRole === 'admin' && <span className="role-badge">Admin</span>}
                <code>{user.id}</code>
              </td>
              <td>{user.username ? `@${user.username}` : user.email}</td>
              <td className="admin-numeric">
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
              <td className="admin-numeric">{user.collaboratingDocuments}</td>
              <td className="admin-numeric">{user.activeSessions}</td>
              <td>
                <div className="admin-row-actions">
                  <Button disabled={busy} onClick={() => onEdit(user)}>
                    <KeyRound size={14} aria-hidden="true" />
                    Sửa
                  </Button>
                  <Button
                    disabled={busy || user.activeSessions === 0}
                    onClick={() => onRevokeSessions(user)}
                  >
                    <LogOut size={14} aria-hidden="true" />
                    Đăng xuất phiên
                  </Button>
                  <Button
                    variant="danger"
                    disabled={busy || user.id === currentUserId}
                    onClick={() => onDelete(user)}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                    Xóa
                  </Button>
                </div>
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
