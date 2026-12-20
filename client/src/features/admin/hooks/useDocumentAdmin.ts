import { useCallback, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AdminDocument, AdminUser } from '../../../../../shared/documentAdmin';
import {
  AdminApiError,
  deleteAdminDocument,
  deleteAdminUser,
  revokeAdminUserSessions,
  updateAdminUser,
  type AdminFilters,
  type AdminUserFilters,
} from '../api/adminApi';
import { adminDocumentsOptions, adminKeys, adminUsersOptions, type AdminSession } from '../queries/adminQueries';

/** The operator key stays outside query keys and persisted storage. */
export function useDocumentAdmin(activeTab: 'documents' | 'users' = 'documents') {
  const client = useQueryClient();
  const [session, setSession] = useState<AdminSession | null>(null);
  const activeSession = useRef(session);
  activeSession.current = session;
  const [filters, setFilters] = useState<AdminFilters>({ q: '', status: 'active', page: 1 });
  const [usersFilters, setUsersFilters] = useState<AdminUserFilters>({ q: '', page: 1 });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [userMutating, setUserMutating] = useState(false);
  const deletion = useRef<AbortController | null>(null);
  const query = useQuery(adminDocumentsOptions(session, filters));
  const usersQuery = useQuery(adminUsersOptions(session, usersFilters, activeTab === 'users'));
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
  const usersData = usersQuery.data ?? null;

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
    if (!usersData) return;
    const lastPage = Math.max(1, Math.ceil(usersData.totalMatches / usersData.pageSize));
    if (usersData.page > lastPage) setUsersFilters((current) => ({ ...current, page: lastPage }));
  }, [usersData]);

  useEffect(() => {
    const activeError = query.error || usersQuery.error;
    if (!activeError) return;
    setError(activeError.message);
    if (activeError instanceof AdminApiError && [401, 404].includes(activeError.status)) lock();
  }, [query.error, usersQuery.error, lock]);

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

  async function runUserAction(
    action: (key: string, signal: AbortSignal) => Promise<string>,
  ): Promise<boolean> {
    if (!session || deletion.current || userMutating) return false;
    const current = session;
    const controller = new AbortController();
    deletion.current = controller;
    setUserMutating(true);
    setError(null);
    setNotice(null);
    try {
      const message = await action(current.key, controller.signal);
      if (controller.signal.aborted || activeSession.current !== current) return false;
      setNotice(message);
      await client.invalidateQueries({ queryKey: adminKeys.session(current.id) });
      return true;
    } catch (cause) {
      if (!controller.signal.aborted && activeSession.current === current) {
        if (cause instanceof AdminApiError && cause.status === 401) lock();
        setError(cause instanceof Error ? cause.message : 'Không thực hiện được yêu cầu.');
      }
      return false;
    } finally {
      setUserMutating(false);
      if (deletion.current === controller) deletion.current = null;
    }
  }

  function updateUser(user: AdminUser, body: { name?: string; newPassword?: string }) {
    return runUserAction(async (key, signal) => {
      await updateAdminUser(key, user, body, signal);
      return body.newPassword
        ? `Đã cập nhật tài khoản ${user.email} và thu hồi các phiên đăng nhập cũ.`
        : `Đã cập nhật tên hiển thị cho ${user.email}.`;
    });
  }

  function revokeUserSessions(user: AdminUser) {
    return runUserAction(async (key, signal) => {
      const result = await revokeAdminUserSessions(key, user, signal);
      return `Đã đăng xuất ${result.revokedSessions} phiên của ${user.email}.`;
    });
  }

  function deleteUser(user: AdminUser, confirmation: string) {
    return runUserAction(async (key, signal) => {
      await deleteAdminUser(key, user, confirmation, signal);
      return `Đã xóa tài khoản ${user.email}.`;
    });
  }

  function unlock(value: string) {
    lock();
    setError(null);
    setSession({ id: crypto.randomUUID(), key: value.trim() });
  }

  return {
    unlocked: session !== null,
    data,
    usersData,
    loading: session !== null && query.isFetching,
    usersLoading: session !== null && usersQuery.isFetching,
    deleting: session !== null && mutation.isPending,
    userMutating,
    error,
    notice,
    filters,
    usersFilters,
    remove,
    updateUser,
    revokeUserSessions,
    deleteUser,
    lock,
    unlock,
    reload: () => {
      setError(null);
      if (activeTab === 'users') void usersQuery.refetch();
      else void query.refetch();
    },
    setFilters: (next: Partial<AdminFilters>) => {
      setError(null);
      setFilters((current) => ({ ...current, ...next, page: next.page ?? 1 }));
    },
    setUsersFilters: (next: Partial<AdminUserFilters>) => {
      setError(null);
      setUsersFilters((current) => ({ ...current, ...next, page: next.page ?? 1 }));
    },
    clearError: () => setError(null),
  };
}
