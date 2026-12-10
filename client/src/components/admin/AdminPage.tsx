import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, FileText, LockKeyhole, RefreshCw, Search } from 'lucide-react';
import type { AdminDocument } from '../../../../shared/documentAdmin';
import { useDocumentAdmin } from '../../hooks/useDocumentAdmin';
import { usePageMetadata } from '../../hooks/usePageMetadata';
import ThemePicker from '../ThemePicker';
import LoadingStatus from '../LoadingStatus';
import AdminDocumentTable from './AdminDocumentTable';
import DeleteDocumentDialog from './DeleteDocumentDialog';
import '../../styles/admin.css';

export default function AdminPage() {
  usePageMetadata('admin', 'Quản trị tài liệu');
  const admin = useDocumentAdmin();
  const [key, setKey] = useState('');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<AdminDocument | null>(null);
  useEffect(() => { if (!admin.unlocked) setSelected(null); }, [admin.unlocked]);
  const closeDialog = () => setSelected(null);
  const data = admin.data;
  const pages = data ? Math.max(1, Math.ceil(data.totalMatches / data.pageSize)) : 1;
  const firstResult = data && data.totalMatches > 0 ? (data.page - 1) * data.pageSize + 1 : 0;
  const lastResult = data ? Math.min(data.page * data.pageSize, data.totalMatches) : 0;
  return (
    <div className="admin-shell">
      <header className="admin-header">
        <div className="admin-brand"><a href="/">SyncWrite</a><span>Quản trị</span></div>
        <div className="admin-header-actions"><ThemePicker triggerClassName="admin-button admin-header-button" />{admin.unlocked && (
          <button className="admin-button admin-header-button" type="button" onClick={() => { admin.lock(); closeDialog(); }}>
            <LockKeyhole size={16} aria-hidden="true" /><span>Khóa trang quản trị</span>
          </button>
        )}</div>
      </header>
      <main className="admin-page">
        <div className="admin-page-heading">
          <div><p className="admin-breadcrumb">Quản trị / Tài liệu</p><h1>Quản trị tài liệu</h1></div>
          {admin.unlocked && <button className="admin-button" type="button" disabled={admin.loading} onClick={admin.reload}>
            <RefreshCw size={16} aria-hidden="true" />Tải lại danh sách
          </button>}
        </div>
        {!admin.unlocked ? (
          <form className="admin-access" onSubmit={(event) => { event.preventDefault(); admin.unlock(key); setKey(''); }}>
            <h2>Truy cập quản trị</h2>
            <label htmlFor="admin-key">Khóa quản trị</label>
            <input id="admin-key" type="password" value={key} onChange={(event) => setKey(event.target.value)} autoComplete="off" required />
            <p>Khóa chỉ được giữ trong tab này. Tải lại hoặc khóa trang sẽ yêu cầu nhập lại.</p>
            <button className="admin-button admin-primary" type="submit" disabled={!key.trim()}>Mở trang quản trị</button>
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
                  <button className="admin-button admin-primary" type="submit" disabled={admin.loading}>Tìm kiếm</button>
                </form>
                {data && <nav className="admin-pagination" aria-label="Phân trang tài liệu">
                  <span>{firstResult}–{lastResult} / {data.totalMatches}<span className="visually-hidden"> tài liệu · Trang {data.page}/{pages}</span></span>
                  <div className="admin-page-buttons">
                    <button className="admin-button admin-icon-button" type="button" aria-label="Trang trước" disabled={admin.loading || data.page <= 1} onClick={() => admin.setFilters({ page: data.page - 1 })}><ChevronLeft size={18} aria-hidden="true" /></button>
                    <button className="admin-button admin-icon-button" type="button" aria-label="Trang sau" disabled={admin.loading || data.page >= pages} onClick={() => admin.setFilters({ page: data.page + 1 })}><ChevronRight size={18} aria-hidden="true" /></button>
                  </div>
                </nav>}
              </div>
              <div className="admin-register-content" aria-busy={admin.loading}>
                {admin.loading && <LoadingStatus>Đang tải danh sách tài liệu…</LoadingStatus>}
                {data && <AdminDocumentTable documents={data.documents} busy={admin.deleting} onDelete={setSelected} />}
              </div>
              <p className="admin-register-note"><FileText size={14} aria-hidden="true" />Mỗi tài liệu có một ID riêng, kể cả khi trùng tên.</p>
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
