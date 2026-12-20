import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { historyComparisonOptions, historyRevisionOptions } from '../queries/historyQueries';

export function useHistoryComparison(docName: string, initialId: string) {
  const [from, setFrom] = useState(initialId);
  const [to, setTo] = useState('live');
  const comparison = useQuery(historyComparisonOptions(docName, from, to));
  const current = comparison.data ?? null;
  const revisionOptions = historyRevisionOptions(docName);
  const revision = useQuery({
    ...revisionOptions,
    queryKey: [...revisionOptions.queryKey, current?.liveRevision ?? 'pending'],
    enabled: !!current?.liveRevision && !comparison.isFetching,
  });

  return {
    from,
    setFrom,
    to,
    setTo,
    current,
    loading: comparison.isFetching,
    error: comparison.error?.message ?? null,
    stale: !!current?.liveRevision && !!revision.data && revision.data !== current.liveRevision,
    revisionError: !!revision.error,
    reload: () => { void comparison.refetch(); },
  };
}
