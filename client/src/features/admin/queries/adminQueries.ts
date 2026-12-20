import { queryOptions } from '@tanstack/react-query';
import { listAdminDocuments, listAdminUsers, type AdminFilters, type AdminUserFilters } from '../api/adminApi';

export interface AdminSession {
  id: string;
  key: string;
}

export const adminKeys = {
  session: (id: string) => ['admin', id] as const,
};

export function adminDocumentsOptions(session: AdminSession | null, filters: AdminFilters) {
  return queryOptions({
    queryKey: [...adminKeys.session(session?.id ?? 'locked'), 'documents', filters],
    queryFn: ({ signal }) => {
      if (!session) throw new Error('admin-locked');
      return listAdminDocuments(session.key, filters, signal);
    },
    enabled: session !== null,
    gcTime: 0,
  });
}

export function adminUsersOptions(session: AdminSession | null, filters: AdminUserFilters, enabled = true) {
  return queryOptions({
    queryKey: [...adminKeys.session(session?.id ?? 'locked'), 'users', filters],
    queryFn: ({ signal }) => {
      if (!session) throw new Error('admin-locked');
      return listAdminUsers(session.key, filters, signal);
    },
    enabled: session !== null && enabled,
    gcTime: 0,
  });
}
