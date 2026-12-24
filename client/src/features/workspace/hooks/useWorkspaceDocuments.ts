import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getWorkspaceDocuments } from '../api/workspaceApi';
import { workspaceQueryKeys } from '../api/workspaceQueryKeys';
import type { WorkspaceDocumentQuery } from '../../../../../shared/workspace';

export type WorkspaceSection = 'mine' | 'shared' | 'invitations' | 'settings';

export function useWorkspaceDocuments(userId: string, section: WorkspaceSection) {
  const [search, setSearch] = useState('');
  const [sort, changeSort] = useState<WorkspaceDocumentQuery['sort']>('recent');
  const [term, setTerm] = useState('');
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const [page, setPage] = useState(0);

  function resetPages() {
    setCursors([undefined]);
    setPage(0);
  }

  useEffect(() => {
    const next = search.trim();
    if (next === term) return;
    const timer = window.setTimeout(() => {
      setTerm(next);
      resetPages();
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search, term]);

  const personal = section === 'mine' || section === 'shared';
  const filters: WorkspaceDocumentQuery = {
    section: section === 'shared' ? 'shared' : 'mine',
    search: term,
    sort,
    limit: 20,
    cursor: cursors[page],
  };
  const query = useQuery({
    queryKey: workspaceQueryKeys.documents(userId, filters),
    queryFn: ({ signal }) => getWorkspaceDocuments(filters, signal),
    enabled: personal,
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchOnMount: 'always',
    retry: false,
  });

  useEffect(() => {
    if (!query.isFetching && query.data?.items.length === 0 && page > 0)
      setPage(value => value - 1);
  }, [query.isFetching, query.data, page]);

  function changePage(next: number) {
    if (next < page + 1) {
      setPage(value => Math.max(0, value - 1));
    } else if (query.data?.nextCursor) {
      const cursor = query.data.nextCursor;
      setCursors(values => [...values.slice(0, page + 1), cursor]);
      setPage(value => value + 1);
    }
  }

  return {
    documentsLoading: personal && query.isPending,
    documents: query.data?.items || [],
    error: query.error,
    page: page + 1,
    hasNextPage: !!query.data?.nextCursor,
    paging: query.isFetching,
    changePage,
    resetPages,
    search,
    setSearch,
    sort,
    setSort: (value: WorkspaceDocumentQuery['sort']) => {
      changeSort(value);
      resetPages();
    },
  };
}
