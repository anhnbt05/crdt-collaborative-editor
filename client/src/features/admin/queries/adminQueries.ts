import { queryOptions } from '@tanstack/react-query';
import { listAdminDocuments, type AdminFilters } from '../api/adminApi';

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
