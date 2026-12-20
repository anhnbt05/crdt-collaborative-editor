import { useCallback, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AdminDocument } from '../../../../../shared/documentAdmin';
import { AdminApiError, deleteAdminDocument, type AdminFilters } from '../api/adminApi';
import { adminDocumentsOptions, adminKeys, type AdminSession } from '../queries/adminQueries';

/** The operator key stays outside query keys and persisted storage. */
export function useDocumentAdmin() {
  const client = useQueryClient();
  const [session, setSession] = useState<AdminSession | null>(null);
  const activeSession = useRef(session);
  activeSession.current = session;
  const [filters, setFilters] = useState<AdminFilters>({ q: '', status: 'active', page: 1 });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const deletion = useRef<AbortController | null>(null);
  const query = useQuery(adminDocumentsOptions(session, filters));
  const mutation = useMutation({
    mutationFn: ({ document, confirmation, signal }: {
      document: AdminDocument; confirmation: string; signal: AbortSignal;
    }) => {
      const current = activeSession.current;
      if (!current) throw new Error('admin-locked');
      return deleteAdminDocument(current.key, document, confirmation, signal);
    },
    gcTime: 0,
  });
  const data = query.data ?? null;

  const lock = useCallback(() => {
    deletion.current?.abort();
    deletion.current = null;
    const current = activeSession.current;
    activeSession.current = null;
    setSession(null);
    setNotice(null);
    if (current) {
      const queryKey = adminKeys.session(current.id);
      void client.cancelQueries({ queryKey });
      client.removeQueries({ queryKey });
    }
  }, [client]);

  useEffect(() => () => {
    deletion.current?.abort();
    const current = activeSession.current;
    if (current) client.removeQueries({ queryKey: adminKeys.session(current.id) });
  }, [client]);

  useEffect(() => {
    if (!data) return;
    const lastPage = Math.max(1, Math.ceil(data.totalMatches / data.pageSize));
    if (data.page > lastPage) setFilters((current) => ({ ...current, page: lastPage }));
  }, [data]);

  useEffect(() => {
    if (!query.error) return;
    setError(query.error.message);
    if (query.error instanceof AdminApiError && [401, 404].includes(query.error.status)) lock();
  }, [query.error, lock]);

  async function remove(document: AdminDocument, confirmation: string): Promise<boolean> {
    if (!session || deletion.current) return false;
    const current = session;
    const controller = new AbortController();
    deletion.current = controller;
    setError(null);
    setNotice(null);
    try {
      const result = await mutation.mutateAsync({
        document, confirmation, signal: controller.signal,
      });
      if (controller.signal.aborted || activeSession.current !== current) return false;
      setNotice(result.cleanupPending
        ? 'Đã xóa tài liệu khỏi cộng tác. Một số file chưa dọn xong; chọn bộ lọc Đã xóa để thử dọn lại.'
        : 'Đã xóa tài liệu, lịch sử và ảnh trên máy chủ.');
      await client.invalidateQueries({ queryKey: adminKeys.session(current.id) });
      return true;
    } catch (cause) {
      if (!controller.signal.aborted && activeSession.current === current) {
        if (cause instanceof AdminApiError && cause.status === 401) lock();
        setError(cause instanceof Error ? cause.message : 'Chưa xác định được kết quả xóa. Hãy tải lại danh sách.');
      }
      return false;
    } finally {
      if (deletion.current === controller) deletion.current = null;
    }
  }

  function unlock(value: string) {
    lock();
    setError(null);
    setSession({ id: crypto.randomUUID(), key: value.trim() });
  }

  return {
    unlocked: session !== null,
    data,
    loading: session !== null && query.isFetching,
    deleting: session !== null && mutation.isPending,
    error,
    notice,
    filters,
    remove,
    lock,
    unlock,
    reload: () => { setError(null); void query.refetch(); },
    setFilters: (next: Partial<AdminFilters>) => {
      setError(null);
      setFilters((current) => ({ ...current, ...next, page: next.page ?? 1 }));
    },
  };
}
