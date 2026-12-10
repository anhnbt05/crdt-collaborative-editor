import { useCallback, useEffect, useRef, useState } from 'react';
import type { AdminDocument, AdminDocumentList } from '../../../../../shared/documentAdmin';
import { AdminApiError, deleteAdminDocument, listAdminDocuments, type AdminFilters } from '../api/adminApi';

/** The operator key exists only in memory; stale requests never repopulate a locked screen. */
export function useDocumentAdmin() {
  const [key, setKey] = useState<string | null>(null);
  const [filters, setFilters] = useState<AdminFilters>({ q: '', status: 'active', page: 1 });
  const [data, setData] = useState<AdminDocumentList | null>(null);
  const [loading, setLoading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const deletion = useRef<AbortController | null>(null);
  useEffect(() => () => deletion.current?.abort(), []);

  const lock = useCallback(() => {
    deletion.current?.abort();
    setKey(null);
    setData(null);
    setNotice(null);
    setDeleting(false);
  }, []);

  useEffect(() => {
    if (!key) { setLoading(false); return; }
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void listAdminDocuments(key, filters, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      const lastPage = Math.max(1, Math.ceil(result.totalMatches / result.pageSize));
      if (result.page > lastPage) setFilters((current) => ({ ...current, page: lastPage }));
      else setData(result);
    }).catch((cause: unknown) => {
      if (controller.signal.aborted) return;
      if (cause instanceof AdminApiError && (cause.status === 401 || cause.status === 404)) lock();
      setError(cause instanceof Error ? cause.message : 'Không tải được danh sách tài liệu.');
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [key, filters, refresh, lock]);

  const remove = async (document: AdminDocument, confirmation: string): Promise<boolean> => {
    if (!key || deletion.current) return false;
    const controller = new AbortController();
    deletion.current = controller;
    setDeleting(true);
    setError(null);
    setNotice(null);
    try {
      const result = await deleteAdminDocument(key, document, confirmation, controller.signal);
      if (controller.signal.aborted) return false;
      setNotice(result.cleanupPending
        ? 'Đã xóa tài liệu khỏi cộng tác. Một số file chưa dọn xong; chọn bộ lọc Đã xóa để thử dọn lại.'
        : 'Đã xóa tài liệu, lịch sử và ảnh trên máy chủ.');
      setRefresh((value) => value + 1);
      return true;
    } catch (cause) {
      if (!controller.signal.aborted) {
        if (cause instanceof AdminApiError && cause.status === 401) lock();
        setError(cause instanceof Error ? cause.message : 'Chưa xác định được kết quả xóa. Hãy tải lại danh sách.');
      }
      return false;
    } finally {
      if (deletion.current === controller) deletion.current = null;
      if (!controller.signal.aborted) setDeleting(false);
    }
  };

  return { unlocked: key !== null, data, loading, deleting, error, notice, filters, remove, lock,
    unlock: (value: string) => { setData(null); setError(null); setKey(value.trim()); },
    reload: () => setRefresh((value) => value + 1),
    setFilters: (next: Partial<AdminFilters>) => setFilters((current) => ({ ...current, ...next, page: next.page ?? 1 })),
  };
}
