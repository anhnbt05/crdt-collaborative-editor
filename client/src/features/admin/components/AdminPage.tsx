import { useEffect, useState } from 'react';
import { LockKeyhole, RefreshCw, Search } from 'lucide-react';
import type { AdminDocument } from '../../../../../shared/documentAdmin';
import { useDocumentAdmin } from '../hooks/useDocumentAdmin';
import { usePageMetadata } from '../../../shared/hooks/usePageMetadata';
import ThemePicker from '../../../shared/theme/ThemePicker';
import LoadingStatus from '../../../shared/components/LoadingStatus';
import Button from '../../../shared/ui/Button';
import Pagination from '../../../shared/ui/Pagination';
import BrandLogo from '../../../shared/components/BrandLogo';
import AdminDocumentTable from './AdminDocumentTable';
import DeleteDocumentDialog from './DeleteDocumentDialog';
import '../styles/admin.css';

export default function AdminPage() {
  usePageMetadata('admin', 'Quản trị tài liệu');
  const admin = useDocumentAdmin();
  const [key, setKey] = useState('');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<AdminDocument | null>(null);
  useEffect(() => { if (!admin.unlocked) setSelected(null); }, [admin.unlocked]);
  const closeDialog = () => setSelected(null);
  const data = admin.data;
  return (
    <div className="admin-shell">
      <header className="admin-header">
        <div className="admin-brand">
          <a href="/" aria-label="Trang bắt đầu SyncWrite"><BrandLogo className="admin-brand-logo" /><span>SyncWrite</span></a>
          <span>Quản trị</span>
        </div>
        <div className="admin-header-actions"><ThemePicker triggerVariant="secondary" />{admin.unlocked && (
          <Button className="admin-lock-button" aria-label="Khóa trang quản trị" title="Khóa trang quản trị" onClick={() => { admin.lock(); closeDialog(); }}>
            <LockKeyhole size={16} aria-hidden="true" /><span>Khóa trang quản trị</span>
          </Button>
        )}</div>
      </header>
      <main className="admin-page">
        <div className="admin-page-heading">
          <div><h1>Tài liệu</h1><p className="admin-description">Quản lý tài liệu trên máy chủ.</p></div>
          {admin.unlocked && <Button disabled={admin.loading} onClick={admin.reload}>
            <RefreshCw size={16} aria-hidden="true" />Tải lại danh sách
          </Button>}
        </div>
        {!admin.unlocked ? (
          <form className="admin-access" onSubmit={(event) => { event.preventDefault(); admin.unlock(key); setKey(''); }}>
            <h2>Truy cập quản trị</h2>
            <label htmlFor="admin-key">Khóa quản trị</label>
            <input id="admin-key" type="password" value={key} onChange={(event) => setKey(event.target.value)} autoComplete="off" required />
            <p>Khóa chỉ được giữ trong tab này. Tải lại hoặc khóa trang sẽ yêu cầu nhập lại.</p>
            <Button variant="primary" type="submit" disabled={!key.trim()}>Mở trang quản trị</Button>
          </form>
        ) : (
          <>
            <section className="admin-summary" aria-label="Thống kê tài liệu">
              {[['Tổng đã tạo', data?.totalCreated], ['Đang còn', data?.activeCount], ['Đã xóa', data?.deletedCount]].map(([label, value]) => (
                <div className="admin-card" key={label}><span>{label}</span><strong>{value ?? '—'}</strong></div>
              ))}
            </section>
            <section className="admin-register" aria-label="Sổ tài liệu">
              <div className="admin-control-panel">
                <form className="admin-filters" onSubmit={(event) => { event.preventDefault(); admin.setFilters({ q: search }); }}>
                  <label className="admin-search"><span className="visually-hidden">Tìm tài liệu</span>
                    <Search size={16} aria-hidden="true" />
                    <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm theo tên hoặc ID…" maxLength={200} />
                  </label>
                  <label><span className="visually-hidden">Trạng thái</span><select value={admin.filters.status} onChange={(event) => admin.setFilters({ status: event.target.value as typeof admin.filters.status })}>
                    <option value="active">Đang còn</option><option value="deleted">Đã xóa</option><option value="all">Tất cả trạng thái</option>
                  </select></label>
                  <Button variant="primary" type="submit" disabled={admin.loading}>Tìm kiếm</Button>
                </form>
                {data && <Pagination label="Phân trang tài liệu" page={data.page} pageSize={data.pageSize} total={data.totalMatches}
                  busy={admin.loading} onPageChange={(page) => admin.setFilters({ page })} />}
              </div>
              <div className="admin-register-content" aria-busy={admin.loading}>
                {admin.loading && <LoadingStatus>Đang tải danh sách tài liệu…</LoadingStatus>}
                {data && <AdminDocumentTable documents={data.documents} busy={admin.deleting} onDelete={setSelected} />}
              </div>
            </section>
          </>
        )}
        {admin.error && !selected && <p className="admin-error" role="alert">{admin.error}</p>}
        {admin.notice && <p className="admin-notice" role="status">{admin.notice}</p>}
      </main>
      {selected && admin.unlocked && <DeleteDocumentDialog document={selected} busy={admin.deleting} error={admin.error} onClose={closeDialog}
        onConfirm={(confirmation) => { void admin.remove(selected, confirmation).then((removed) => { if (removed) closeDialog(); }); }} />}
    </div>
  );
}
