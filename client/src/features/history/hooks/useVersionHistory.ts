import { useCallback, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type * as Y from 'yjs';
import type { HistoryMetadataUpdate } from '../../../../../shared/historyMetadata';
import { updateHistoryMetadata, type HistoryEntry } from '../model/historyModel';
import { historyKeys, historyListOptions } from '../queries/historyQueries';

const EMPTY_ENTRIES: HistoryEntry[] = [];

export function useVersionHistory(docName: string, ydoc: Y.Doc) {
  const client = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const query = useQuery({ ...historyListOptions(docName), refetchInterval: 3000 });
  const entries = query.data ?? EMPTY_ENTRIES;
  const { refetch } = query;
  const refresh = useCallback(() => refetch(), [refetch]);

  useEffect(() => {
    const profiles = ydoc.getMap('userProfiles');
    const onProfileChange = () => { void refresh(); };
    profiles.observe(onProfileChange);
    return () => profiles.unobserve(onProfileChange);
  }, [ydoc, refresh]);

  function metadataUpdated(id: string, result: HistoryMetadataUpdate) {
    void client.cancelQueries({ queryKey: historyKeys.list(docName), exact: true });
    client.setQueryData<HistoryEntry[]>(historyKeys.list(docName),
      (current) => updateHistoryMetadata(current ?? [], id, result));
    if (!result.entry) setSelectedId((current) => (current === id ? null : current));
  }

  function restored(id: string) {
    setSelectedId((current) => (current === id ? null : current));
    void client.invalidateQueries({ queryKey: historyKeys.document(docName) });
  }

  return {
    entries,
    selected: entries.find((entry) => entry.id === selectedId),
    selectVersion: setSelectedId,
    loading: query.isFetching,
    error: query.error?.message ?? null,
    refresh,
    metadataUpdated,
    restored,
  };
}
