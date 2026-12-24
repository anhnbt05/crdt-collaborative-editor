import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAccessSession } from '../../../shared/access/session';
import { errorMessage } from '../../access/model/presentation';
import {
  answerInvitation,
  getWorkspace,
  getWorkspaceDocuments,
  removeDocument,
  renameDocument,
  saveWorkspace,
} from '../api/workspaceApi';
import type { PersonalWorkspace, WorkspaceOverview } from '../../../../../shared/workspace';
import { useTheme } from '../../../shared/theme/ThemeContext';
import { isThemeId } from '../../../shared/theme/themes';

export type WorkspaceSection = 'mine' | 'shared' | 'invitations' | 'settings';
export function usePersonalWorkspace() {
  const { session } = useAccessSession();
  const userId = session.account!.id;
  const client = useQueryClient();
  const key = ['workspace', userId];
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => getWorkspace(signal),
    refetchInterval: 60_000,
    staleTime: 30_000,
    retry: false,
  });
  const [section, changeSection] = useState<WorkspaceSection>('mine');
  const [search, setSearch] = useState('');
  const [sort, changeSort] = useState<'recent' | 'name'>('recent');
  const [term, setTerm] = useState('');
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const [page, setPage] = useState(0);
  const resetPages = () => {
    setCursors([undefined]);
    setPage(0);
  };
  const personal = section === 'mine' || section === 'shared';
  useEffect(() => {
    const next = search.trim();
    if (next === term) return;
    const timer = window.setTimeout(() => {
      setTerm(next);
      resetPages();
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search, term]);
  const documentQuery = useQuery({
    queryKey: ['workspace', userId, 'documents', section, term, sort, cursors[page]],
    queryFn: ({ signal }) =>
      getWorkspaceDocuments(
        {
          section: section === 'shared' ? 'shared' : 'mine',
          search: term,
          sort,
          limit: 20,
          cursor: cursors[page],
        },
        signal,
      ),
    enabled: personal,
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchOnMount: 'always',
    retry: false,
  });
  useEffect(() => {
    if (!documentQuery.isFetching && documentQuery.data?.items.length === 0 && page > 0)
      setPage((value) => value - 1);
  }, [documentQuery.isFetching, documentQuery.data, page]);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const noticeDuration = 5000;
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), noticeDuration);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const { setTheme } = useTheme();
  const savedTheme = query.data?.workspace.theme;
  useEffect(() => {
    if (isThemeId(savedTheme)) setTheme(savedTheme);
  }, [savedTheme, setTheme]);
  useEffect(
    () => () => {
      void client.cancelQueries({ queryKey: ['workspace', userId] });
      client.removeQueries({ queryKey: ['workspace', userId] });
    },
    [client, userId],
  );
  const refresh = useCallback(
    () => client.invalidateQueries({ queryKey: ['workspace', userId] }),
    [client, userId],
  );
  const clearFeedback = () => { setError(''); setNotice(''); };
  const perform = async (
    work: () => Promise<unknown>,
    message: string,
    { refreshData = true }: { refreshData?: boolean } = {},
  ) => {
    if (pending.current) return false;
    pending.current = true;
    setBusy(true);
    clearFeedback();
    try {
      await work();
      if (refreshData) await refresh();
      setNotice(message);
      return true;
    } catch (cause) {
      setError(errorMessage(cause));
      return false;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  const save = async (value: PersonalWorkspace): Promise<PersonalWorkspace | null> => {
    let saved: PersonalWorkspace | null = null;
    const success = await perform(async () => {
      saved = await saveWorkspace(value);
      await client.cancelQueries({ queryKey: key, exact: true });
      client.setQueryData<WorkspaceOverview>(key, current =>
        current && saved ? { ...current, workspace: saved } : current);
    }, 'Đã lưu workspace của bạn.', { refreshData: false });
    return success ? saved : null;
  };
  return {
    ...query,
    isPending: query.isPending,
    documentsLoading: personal && documentQuery.isPending,
    documents: documentQuery.data?.items || [],
    page: page + 1,
    hasNextPage: !!documentQuery.data?.nextCursor,
    paging: documentQuery.isFetching,
    changePage: (next: number) => {
      if (next < page + 1) setPage((value) => Math.max(0, value - 1));
      else if (documentQuery.data?.nextCursor) {
        setCursors((values) => [...values.slice(0, page + 1), documentQuery.data!.nextCursor!]);
        setPage((value) => value + 1);
      }
    },
    section,
    setSection: (value: WorkspaceSection) => {
      changeSection(value);
      setNotice('');
      setError('');
      resetPages();
    },
    search,
    setSearch,
    sort,
    setSort: (value: 'recent' | 'name') => {
      changeSort(value);
      resetPages();
    },
    busy,
    clearFeedback,
    error: error || (documentQuery.error ? errorMessage(documentQuery.error) : ''),
    notice,
    noticeDuration,
    remove: (id: string) =>
      perform(
        () => removeDocument(id),
        'Đã xóa tài liệu trên máy chủ. Bản sao lưu trên thiết bị vẫn được giữ.',
      ),
    rename: (id: string, title: string) =>
      perform(() => renameDocument(id, title), 'Đã đổi tên tài liệu.'),
    answer: (id: string, accept: boolean) =>
      perform(
        () => answerInvitation(id, accept),
        accept ? 'Đã nhận lời mời cộng tác.' : 'Đã từ chối lời mời.',
      ),
    save,
  };
}
