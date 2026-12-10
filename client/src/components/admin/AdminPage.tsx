import { useEffect, useState } from 'react';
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
  return (
    <div className="admin-shell">
      <header className="admin-header">
        <a className="brand-title" href="/">SyncWrite</a>
        <div className="admin-header-actions"><ThemePicker />{admin.unlocked && (
          <button className="admin-button" type="button" onClick={() => { admin.lock(); closeDialog(); }}>Khóa trang quản trị</button>
        )}</div>
      </header>
      <main className="admin-page">
        <h1>Quản trị tài liệu</h1>
        <p className="admin-description">Theo dõi số lượng tài liệu và quản lý dữ liệu trên máy chủ.</p>
        {!admin.unlocked ? (
          <form className="admin-access" onSubmit={(event) => { event.preventDefault(); admin.unlock(key); setKey(''); }}>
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
            <form className="admin-filters" onSubmit={(event) => { event.preventDefault(); admin.setFilters({ q: search }); }}>
              <label className="admin-search">Tìm tài liệu<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tên, ID hoặc mã lưu trữ" maxLength={200} /></label>
              <label>Trạng thái<select value={admin.filters.status} onChange={(event) => admin.setFilters({ status: event.target.value as typeof admin.filters.status })}>
                <option value="active">Đang còn</option><option value="deleted">Đã xóa</option><option value="all">Tất cả</option>
              </select></label>
              <button className="admin-button" type="submit" disabled={admin.loading}>Tìm kiếm</button>
              <button className="admin-button" type="button" disabled={admin.loading} onClick={admin.reload}>Tải lại danh sách</button>
            </form>
            {admin.loading && <LoadingStatus>Đang tải danh sách tài liệu…</LoadingStatus>}
            {data && <><AdminDocumentTable documents={data.documents} busy={admin.deleting} onDelete={setSelected} />
              <nav className="admin-pagination" aria-label="Phân trang tài liệu">
                <span>{data.totalMatches} tài liệu · Trang {data.page}/{pages}</span>
                <button className="admin-button" type="button" disabled={admin.loading || data.page <= 1} onClick={() => admin.setFilters({ page: data.page - 1 })}>Trang trước</button>
                <button className="admin-button" type="button" disabled={admin.loading || data.page >= pages} onClick={() => admin.setFilters({ page: data.page + 1 })}>Trang sau</button>
              </nav></>}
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
