import { queryOptions } from '@tanstack/react-query';
import { compareHistory, historyRevision, listHistory, previewHistory } from '../api/historyApi';
import { reconcileHistory, type HistoryEntry } from '../model/historyModel';

export const historyKeys = {
  document: (doc: string) => ['history', doc] as const,
  list: (doc: string) => [...historyKeys.document(doc), 'list'] as const,
};

export function historyListOptions(doc: string) {
  return queryOptions({
    queryKey: historyKeys.list(doc),
    queryFn: ({ signal }) => listHistory(doc, signal),
    gcTime: 60_000,
    structuralSharing: (previous, incoming) =>
      reconcileHistory((previous as HistoryEntry[] | undefined) ?? [], incoming as HistoryEntry[]),
  });
}

export function historyPreviewOptions(doc: string, id: string) {
  return queryOptions({
    queryKey: [...historyKeys.document(doc), 'preview', id],
    queryFn: ({ signal }) => previewHistory(doc, id, signal),
    gcTime: 0,
    staleTime: Infinity,
    refetchOnMount: 'always',
    refetchOnReconnect: false,
  });
}

export function historyComparisonOptions(doc: string, from: string, to: string) {
  return queryOptions({
    queryKey: [...historyKeys.document(doc), 'comparison', from, to],
    queryFn: ({ signal }) => compareHistory(doc, from, to, signal),
    gcTime: 0,
    staleTime: Infinity,
    refetchOnReconnect: false,
  });
}

export function historyRevisionOptions(doc: string) {
  return queryOptions({
    queryKey: [...historyKeys.document(doc), 'revision'],
    queryFn: ({ signal }) => historyRevision(doc, signal),
    refetchInterval: 2000,
  });
}
