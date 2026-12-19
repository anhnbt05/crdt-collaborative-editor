import { useEffect, useState } from 'react';
import { HistoryApiError, previewHistory, restoreHistory } from '../api/historyApi';

type PreviewMode = 'inline' | 'expanded' | 'confirming';
type Preview = Awaited<ReturnType<typeof previewHistory>>;

interface PreviewOptions {
  docName: string;
  id: string;
  userId: string;
  onRestored: (id: string) => void;
  onRestoreNotice: (message: string) => void;
}

export function useHistoryPreview({ docName, id, userId, onRestored, onRestoreNotice }: PreviewOptions) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [mode, setMode] = useState<PreviewMode>('inline');
  const [restoring, setRestoring] = useState(false);
  const [failure, setFailure] = useState<{ message: string; reviewRequired: boolean } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    previewHistory(docName, id, signal)
      .then((result) => {
        if (!signal.aborted) setPreview(result);
      })
      .catch((cause) => {
        if (!signal.aborted) {
          setPreviewError(cause instanceof Error ? cause.message : 'Không tải được bản xem trước');
        }
      });
    return () => controller.abort();
  }, [docName, id]);

  const canRestore = preview?.id === id && !restoring && !failure?.reviewRequired;

  function requestRestore() {
    if (!canRestore) return;
    setFailure(null);
    setMode('confirming');
  }

  async function confirmRestore() {
    if (!canRestore || mode !== 'confirming') return;
    setRestoring(true);
    try {
      await restoreHistory(docName, id, userId, preview.precondition);
      onRestored(id);
    } catch (cause) {
      if (cause instanceof HistoryApiError && cause.applied) onRestoreNotice(cause.message);
      setFailure({
        message: cause instanceof Error ? cause.message : 'Khôi phục thất bại',
        reviewRequired: cause instanceof HistoryApiError && cause.reason === 'stale-preview',
      });
      setMode((current) => (current === 'confirming' ? 'expanded' : current));
    } finally {
      setRestoring(false);
    }
  }

  return {
    preview,
    previewError,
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
