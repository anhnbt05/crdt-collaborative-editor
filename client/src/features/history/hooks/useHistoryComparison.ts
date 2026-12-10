import { useEffect, useState } from 'react';
import type { HistoryComparison } from '../../../../../shared/historyComparison';
import { compareHistory, historyRevision } from '../api/historyApi';

export function useHistoryComparison(docName: string, initialId: string) {
  const [from, setFrom] = useState(initialId);
  const [to, setTo] = useState('live');
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<HistoryComparison | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [revisionError, setRevisionError] = useState(false);
  const current = result?.from.id === from && result.to.id === to ? result : null;

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void (async () => {
      try {
        const data = await compareHistory(docName, from, to, controller.signal);
        if (controller.signal.aborted) return;
        setResult(data);
        setStale(false);
        setRevisionError(false);
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Không tải được so sánh');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [docName, from, to, attempt]);

  useEffect(() => {
    if (!current?.liveRevision) return;
    const controller = new AbortController();
    let pending = false;
    const check = async () => {
      if (pending) return;
      pending = true;
      try {
        const revision = await historyRevision(docName, controller.signal);
        if (controller.signal.aborted) return;
        if (revision !== current.liveRevision) setStale(true);
        setRevisionError(false);
      } catch {
        if (!controller.signal.aborted) setRevisionError(true);
      } finally {
        pending = false;
      }
    };
    // Check immediately as live may have changed while the comparison was loading.
    void check();
    const timer = window.setInterval(() => {
      void check();
    }, 2000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [docName, current]);

  return {
    from,
    setFrom,
    to,
    setTo,
    current,
    loading,
    error,
    stale,
    revisionError,
    reload: () => setAttempt((value) => value + 1),
  };
}
