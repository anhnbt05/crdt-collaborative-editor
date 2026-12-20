import { useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { historyPreviewOptions } from '../queries/historyQueries';
import { HistoryApiError, restoreHistory } from '../api/historyApi';

type PreviewMode = 'inline' | 'expanded' | 'confirming';

interface PreviewOptions {
  docName: string;
  id: string;
  userId: string;
  onRestored: (id: string) => void;
  onRestoreNotice: (message: string) => void;
}

export function useHistoryPreview({ docName, id, userId, onRestored, onRestoreNotice }: PreviewOptions) {
  const query = useQuery(historyPreviewOptions(docName, id));
  const preview = query.isFetching ? null : query.data ?? null;
  const mutation = useMutation({
    mutationFn: (precondition: string) => restoreHistory(docName, id, userId, precondition),
  });
  const inFlight = useRef(false);
  const restoring = mutation.isPending;
  const [mode, setMode] = useState<PreviewMode>('inline');
  const [failure, setFailure] = useState<{ message: string; reviewRequired: boolean } | null>(null);

  const canRestore = preview?.id === id && !restoring && !failure?.reviewRequired;

  function requestRestore() {
    if (!canRestore) return;
    setFailure(null);
    setMode('confirming');
  }

  async function confirmRestore() {
    if (!canRestore || mode !== 'confirming' || inFlight.current) return;
    inFlight.current = true;
    try {
      await mutation.mutateAsync(preview.precondition);
      onRestored(id);
    } catch (cause) {
      if (cause instanceof HistoryApiError && cause.applied) onRestoreNotice(cause.message);
      setFailure({
        message: cause instanceof Error ? cause.message : 'Khôi phục thất bại',
        reviewRequired: cause instanceof HistoryApiError && cause.reason === 'stale-preview',
      });
      setMode((current) => (current === 'confirming' ? 'expanded' : current));
    } finally {
      inFlight.current = false;
    }
  }

  return {
    preview,
    previewError: query.error?.message ?? null,
    mode,
    expand: () => setMode('expanded'),
    close: () => setMode('inline'),
    canRestore,
    restoring,
    failure,
    requestRestore,
    confirmRestore,
  };
}
