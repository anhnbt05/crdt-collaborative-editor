import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AdminDocument, AdminUser } from '../../../../../shared/documentAdmin';
import { useAccessSession } from '../../../shared/access/session';
import { signOut } from '../../access/api/authApi';
import {
  AdminApiError,
  deleteAdminDocument,
  deleteAdminUser,
  revokeAdminUserSessions,
  updateAdminUser,
  type AdminFilters,
  type AdminUserFilters,
} from '../api/adminApi';
import {
  adminDocumentsOptions,
  adminKeys,
  adminUsersOptions,
  type AdminSession,
} from '../queries/adminQueries';

/** Cookie-authenticated requests; visit-scoped caches fence late mutation results. */
export function useDocumentAdmin(activeTab: 'documents' | 'users' = 'documents') {
  const client = useQueryClient();
  const { session: identity, setSession: setIdentity } = useAccessSession();
  const session = useMemo<AdminSession>(
    () => ({ id: crypto.randomUUID() }),
    [identity.account?.id],
  );
  const activeSession = useRef<AdminSession | null>(session);
  const deletion = useRef<AbortController | null>(null);
  const [filters, setFilters] = useState<AdminFilters>({ q: '', status: 'active', page: 1 });
  const [usersFilters, setUsersFilters] = useState<AdminUserFilters>({ q: '', page: 1 });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [userMutating, setUserMutating] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const query = useQuery(adminDocumentsOptions(session, filters));
  const usersQuery = useQuery(adminUsersOptions(session, usersFilters, activeTab === 'users'));
  const mutation = useMutation({
    mutationFn: ({
      document,
      confirmation,
      signal,
    }: {
      document: AdminDocument;
      confirmation: string;
      signal: AbortSignal;
    }) => deleteAdminDocument(document, confirmation, signal),
    gcTime: 0,
  });

  const clearSession = useCallback(() => {
    deletion.current?.abort();
    deletion.current = null;
    activeSession.current = null;
    const queryKey = adminKeys.session(session.id);
    void client.cancelQueries({ queryKey });
    client.removeQueries({ queryKey });
  }, [client, session]);
  useEffect(() => {
    activeSession.current = session;
    return clearSession;
  }, [session, clearSession]);
  const authorizationFailed = useCallback(
    (cause: unknown) => {
      if (!(cause instanceof AdminApiError) || ![401, 403].includes(cause.status)) return;
      clearSession();
      setIdentity({
        ...identity,
        account: cause.status === 401 ? null : { ...identity.account!, systemRole: 'user' },
        workspace: undefined,
      });
    },
    [clearSession, identity, setIdentity],
  );
  useEffect(() => {
    const cause = query.error || usersQuery.error;
    if (cause) {
      setError(cause.message);
      authorizationFailed(cause);
    }
  }, [query.error, usersQuery.error, authorizationFailed]);
  useEffect(() => {
    if (query.data) {
      const last = Math.max(1, Math.ceil(query.data.totalMatches / query.data.pageSize));
      if (query.data.page > last) setFilters((value) => ({ ...value, page: last }));
    }
  }, [query.data]);
  useEffect(() => {
    if (usersQuery.data) {
      const last = Math.max(1, Math.ceil(usersQuery.data.totalMatches / usersQuery.data.pageSize));
      if (usersQuery.data.page > last) setUsersFilters((value) => ({ ...value, page: last }));
    }
  }, [usersQuery.data]);

  async function perform(action: (signal: AbortSignal) => Promise<string>, userAction = false) {
    const current = activeSession.current;
    if (!current || deletion.current || loggingOut) return false;
    const controller = new AbortController();
    deletion.current = controller;
    if (userAction) setUserMutating(true);
    setError(null);
    setNotice(null);
    try {
      const message = await action(controller.signal);
      if (controller.signal.aborted || activeSession.current !== current) return false;
      setNotice(message);
      await client.invalidateQueries({ queryKey: adminKeys.session(current.id) });
      return true;
    } catch (cause) {
      if (!controller.signal.aborted && activeSession.current === current) {
        authorizationFailed(cause);
        setError(cause instanceof Error ? cause.message : 'Không thực hiện được yêu cầu.');
      }
      return false;
    } finally {
      if (userAction) setUserMutating(false);
      if (deletion.current === controller) deletion.current = null;
    }
  }
  async function logout() {
    if (loggingOut) return;
    setLoggingOut(true);
    setError(null);
    try {
      await signOut(identity);
      clearSession();
      setIdentity({ ...identity, account: null, workspace: undefined });
    } catch {
      setError('Chưa thể đăng xuất. Hãy kiểm tra kết nối và thử lại.');
    } finally {
      setLoggingOut(false);
    }
  }
  return {
    currentUserId: identity.account?.id,
    data: query.data ?? null,
    usersData: usersQuery.data ?? null,
    loading: query.isFetching,
    usersLoading: usersQuery.isFetching,
    deleting: mutation.isPending,
    userMutating,
    loggingOut,
    error,
    notice,
    filters,
    usersFilters,
    logout,
    remove: (document: AdminDocument, confirmation: string) =>
      perform(async (signal) => {
        const result = await mutation.mutateAsync({ document, confirmation, signal });
        return result.cleanupPending
          ? 'Đã xóa tài liệu khỏi cộng tác. Một số file chưa dọn xong; chọn bộ lọc Đã xóa để thử dọn lại.'
          : 'Đã xóa tài liệu, lịch sử và ảnh trên máy chủ.';
      }),
    updateUser: (user: AdminUser, body: { name?: string; newPassword?: string }) =>
      perform(async (signal) => {
        await updateAdminUser(user, body, signal);
        return body.newPassword
          ? `Đã cập nhật tài khoản ${user.name} và thu hồi các phiên đăng nhập cũ.`
          : `Đã cập nhật tên hiển thị cho ${user.name}.`;
      }, true),
    revokeUserSessions: (user: AdminUser) =>
      perform(async (signal) => {
        const result = await revokeAdminUserSessions(user, signal);
        return `Đã đăng xuất ${result.revokedSessions} phiên của ${user.name}.`;
      }, true),
    deleteUser: (user: AdminUser, confirmation: string) =>
      perform(async (signal) => {
        await deleteAdminUser(user, confirmation, signal);
        return `Đã xóa tài khoản ${user.name}.`;
      }, true),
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
