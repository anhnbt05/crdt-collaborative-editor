import { useCallback, useEffect, useRef, useState } from 'react';
import type * as Y from 'yjs';
import type { HistoryMetadataUpdate } from '../../../../../shared/historyMetadata';
import { listHistory } from '../api/historyApi';
import { reconcileHistory, updateHistoryMetadata, type HistoryEntry } from '../model/historyModel';

export function useVersionHistory(docName: string, ydoc: Y.Doc) {
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRequest = useRef<AbortController | null>(null);

  const refresh = useCallback(
    async (showLoading = true) => {
      listRequest.current?.abort();
      const controller = new AbortController();
      listRequest.current = controller;
      if (showLoading) setLoading(true);
      try {
        const list = await listHistory(docName, controller.signal);
        if (controller.signal.aborted) return;
        setEntries((previous) => reconcileHistory(previous, list));
        setSelectedId((current) => (list.some((item) => item.id === current) ? current : null));
        setError(null);
      } catch (cause) {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : 'Không tải được lịch sử phiên bản');
        }
      } finally {
        if (!controller.signal.aborted) {
          listRequest.current = null;
          setLoading(false);
        }
      }
    },
    [docName],
  );

  useEffect(() => {
    void refresh();
    // Saving finishes after the editor update, so refresh while the panel is open.
    const timer = window.setInterval(() => {
      if (!listRequest.current) void refresh(false);
    }, 3000);
    return () => {
      window.clearInterval(timer);
      listRequest.current?.abort();
    };
  }, [refresh]);

  useEffect(() => {
    const profiles = ydoc.getMap('userProfiles');
    const onProfileChange = () => {
      void refresh();
    };
    profiles.observe(onProfileChange);
    return () => profiles.unobserve(onProfileChange);
  }, [ydoc, refresh]);

  function metadataUpdated(id: string, result: HistoryMetadataUpdate) {
    listRequest.current?.abort();
    listRequest.current = null;
    setLoading(false);
    setEntries((current) => updateHistoryMetadata(current, id, result));
    if (!result.entry) setSelectedId((current) => (current === id ? null : current));
  }

  function restored(id: string) {
    setSelectedId((current) => (current === id ? null : current));
    void refresh();
  }

  return {
    entries,
    selected: entries.find((entry) => entry.id === selectedId),
    selectVersion: setSelectedId,
    loading,
    error,
    refresh,
    metadataUpdated,
    restored,
  };
}
