import { useState } from 'react';
import { FileText, LogOut, RefreshCw, Search, Users } from 'lucide-react';
import type { AdminDocument, AdminUser } from '../../../../../shared/documentAdmin';
import { useDocumentAdmin } from '../hooks/useDocumentAdmin';
import { usePageMetadata } from '../../../shared/hooks/usePageMetadata';
import ThemePicker from '../../../shared/theme/ThemePicker';
import LoadingStatus from '../../../shared/components/LoadingStatus';
import Button from '../../../shared/ui/Button';
import Pagination from '../../../shared/ui/Pagination';
import BrandLogo from '../../../shared/components/BrandLogo';
import AdminDocumentTable from './AdminDocumentTable';
import AdminUserTable from './AdminUserTable';
import DeleteDocumentDialog from './DeleteDocumentDialog';
import DeleteUserDialog from './DeleteUserDialog';
import EditUserDialog from './EditUserDialog';
import '../styles/admin.css';

type AdminTab = 'documents' | 'users';

export default function AdminPage() {
  usePageMetadata('admin', 'Quản trị hệ thống');
  const [activeTab, setActiveTab] = useState<AdminTab>('documents');
  const admin = useDocumentAdmin(activeTab);
  const [search, setSearch] = useState('');
  const [userSearch, setUserSearch] = useState('');
  const [selected, setSelected] = useState<AdminDocument | null>(null);
  const [editingUser, setEditingUser] = useState<AdminUser | null>(null);
  const [deletingUser, setDeletingUser] = useState<AdminUser | null>(null);

  const closeDialog = () => setSelected(null);
  const closeUserDialogs = () => {
    setEditingUser(null);
    setDeletingUser(null);
    admin.clearError();
  };
  const data = admin.data;
  const usersData = admin.usersData;
  const hasOpenDialog = Boolean(selected || editingUser || deletingUser);

  return (
    <div className="admin-shell">
      <header className="admin-header">
        <div className="admin-brand">
          <a href="/" aria-label="Trang bắt đầu SyncWrite">
            <BrandLogo className="admin-brand-logo" />
            <span>SyncWrite</span>
          </a>
          <span>Quản trị</span>
        </div>
        <div className="admin-header-actions">
          <ThemePicker triggerVariant="secondary" />
          <Button
            className="admin-lock-button"
            aria-label="Đăng xuất"
            title="Đăng xuất"
            disabled={admin.loggingOut}
            onClick={() => void admin.logout()}
          >
            <LogOut size={16} aria-hidden="true" />
            <span>Đăng xuất</span>
          </Button>
        </div>
      </header>
      <main className="admin-page">
        <div className="admin-page-heading">
          <div>
            <h1>{activeTab === 'documents' ? 'Tài liệu' : 'Người dùng'}</h1>
            <p className="admin-description">
              {activeTab === 'documents'
                ? 'Quản lý tài liệu và chủ sở hữu trên máy chủ.'
                : 'Quản lý tài khoản, phiên đăng nhập và quyền sở hữu.'}
            </p>
          </div>
          <Button
            disabled={activeTab === 'documents' ? admin.loading : admin.usersLoading}
            onClick={admin.reload}
          >
            <RefreshCw size={16} aria-hidden="true" />
            Tải lại danh sách
          </Button>
        </div>
        <>
          <nav className="admin-tabs" aria-label="Danh mục quản trị">
            <Button
              variant="unstyled"
              type="button"
              className={`admin-tab ${activeTab === 'documents' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('documents')}
            >
              <FileText size={16} aria-hidden="true" />
              <span>Tài liệu</span>
            </Button>
            <Button
              variant="unstyled"
              type="button"
              className={`admin-tab ${activeTab === 'users' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('users')}
            >
              <Users size={16} aria-hidden="true" />
              <span>Người dùng</span>
            </Button>
          </nav>

          {activeTab === 'documents' ? (
            <>
              <section className="admin-summary" aria-label="Thống kê tài liệu">
                {[
                  ['Tổng đã tạo', data?.totalCreated],
                  ['Đang còn', data?.activeCount],
                  ['Đã xóa', data?.deletedCount],
                ].map(([label, value]) => (
                  <div className="admin-card" key={label}>
                    <span>{label}</span>
                    <strong>{value ?? '—'}</strong>
                  </div>
                ))}
              </section>
              <section className="admin-register" aria-label="Sổ tài liệu">
                <div className="admin-control-panel">
                  <form
                    className="admin-filters"
                    onSubmit={(event) => {
                      event.preventDefault();
                      admin.setFilters({ q: search });
                    }}
                  >
                    <label className="admin-search">
                      <span className="visually-hidden">Tìm tài liệu</span>
                      <Search size={16} aria-hidden="true" />
                      <input
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        placeholder="Tìm theo tên, ID hoặc người sở hữu…"
                        maxLength={200}
                      />
                    </label>
                    <label>
                      <span className="visually-hidden">Trạng thái</span>
                      <select
                        value={admin.filters.status}
                        onChange={(event) =>
                          admin.setFilters({
                            status: event.target.value as typeof admin.filters.status,
                          })
                        }
                      >
                        <option value="active">Đang còn</option>
                        <option value="deleted">Đã xóa</option>
                        <option value="all">Tất cả trạng thái</option>
                      </select>
                    </label>
                    <Button variant="primary" type="submit" disabled={admin.loading}>
                      Tìm kiếm
                    </Button>
                  </form>
                  {data && (
                    <Pagination
                      label="Phân trang tài liệu"
                      page={data.page}
                      pageSize={data.pageSize}
                      total={data.totalMatches}
                      busy={admin.loading}
                      onPageChange={(page) => admin.setFilters({ page })}
                    />
                  )}
                </div>
                <div className="admin-register-content" aria-busy={admin.loading}>
                  {admin.loading && <LoadingStatus>Đang tải danh sách tài liệu…</LoadingStatus>}
                  {data && (
                    <AdminDocumentTable
                      documents={data.documents}
                      busy={admin.deleting}
                      onDelete={setSelected}
                    />
                  )}
                </div>
              </section>
            </>
          ) : (
            <>
              <section className="admin-summary" aria-label="Thống kê người dùng">
                {[
                  ['Tổng người dùng', usersData?.totalUsers],
                  ['Đang có phiên đăng nhập', usersData?.activeSessionUsers],
                ].map(([label, value]) => (
                  <div className="admin-card" key={label}>
                    <span>{label}</span>
                    <strong>{value ?? '—'}</strong>
                  </div>
                ))}
              </section>
              <section className="admin-register" aria-label="Danh sách người dùng">
                <div className="admin-control-panel">
                  <form
                    className="admin-filters"
                    onSubmit={(event) => {
                      event.preventDefault();
                      admin.setUsersFilters({ q: userSearch });
                    }}
                  >
                    <label className="admin-search">
                      <span className="visually-hidden">Tìm người dùng</span>
                      <Search size={16} aria-hidden="true" />
                      <input
                        value={userSearch}
                        onChange={(event) => setUserSearch(event.target.value)}
                        placeholder="Tìm theo tên, email hoặc ID…"
                        maxLength={200}
                      />
                    </label>
                    <Button variant="primary" type="submit" disabled={admin.usersLoading}>
                      Tìm kiếm
                    </Button>
                  </form>
                  {usersData && (
                    <Pagination
                      label="Phân trang người dùng"
                      page={usersData.page}
                      pageSize={usersData.pageSize}
                      total={usersData.totalMatches}
                      busy={admin.usersLoading}
                      onPageChange={(page) => admin.setUsersFilters({ page })}
                    />
                  )}
                </div>
                <div className="admin-register-content" aria-busy={admin.usersLoading}>
                  {admin.usersLoading && (
                    <LoadingStatus>Đang tải danh sách người dùng…</LoadingStatus>
                  )}
                  {usersData && (
                    <AdminUserTable
                      currentUserId={admin.currentUserId}
                      users={usersData.users}
                      busy={admin.userMutating}
                      onEdit={(user) => {
                        admin.clearError();
                        setEditingUser(user);
                      }}
                      onRevokeSessions={(user) => {
                        void admin.revokeUserSessions(user);
                      }}
                      onDelete={(user) => {
                        admin.clearError();
                        setDeletingUser(user);
                      }}
                      onFilterDocuments={(user) => {
                        setSearch(user.email);
                        admin.setFilters({ q: user.email, status: 'active', page: 1 });
                        setActiveTab('documents');
                      }}
                    />
                  )}
                </div>
              </section>
            </>
          )}
        </>
        {admin.error && !hasOpenDialog && (
          <p className="admin-error" role="alert">
            {admin.error}
          </p>
        )}
        {admin.notice && (
          <p className="admin-notice" role="status">
            {admin.notice}
          </p>
        )}
      </main>
      {selected && (
        <DeleteDocumentDialog
          document={selected}
          busy={admin.deleting}
          error={admin.error}
          onClose={closeDialog}
          onConfirm={(confirmation) => {
            void admin.remove(selected, confirmation).then((removed) => {
              if (removed) closeDialog();
            });
          }}
        />
      )}
      {editingUser && (
        <EditUserDialog
          user={editingUser}
          busy={admin.userMutating}
          error={admin.error}
          onClose={closeUserDialogs}
          onConfirm={(body) => {
            void admin.updateUser(editingUser, body).then((updated) => {
              if (updated) closeUserDialogs();
            });
          }}
        />
      )}
      {deletingUser && (
        <DeleteUserDialog
          user={deletingUser}
          busy={admin.userMutating}
          error={admin.error}
          onClose={closeUserDialogs}
          onConfirm={(confirmation) => {
            void admin.deleteUser(deletingUser, confirmation).then((deleted) => {
              if (deleted) closeUserDialogs();
            });
          }}
        />
      )}
    </div>
  );
}
