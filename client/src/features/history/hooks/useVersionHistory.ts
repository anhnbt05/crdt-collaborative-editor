import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type * as Y from 'yjs';
import type { HistoryMetadataUpdate } from '../../../../../shared/historyMetadata';
import { DEFAULT_FONT, type EditorFontId } from '../../../shared/document/fonts';
import { GROUP_MS, type HistoryEntry } from '../model/historyModel';
import { HistoryApiError, listHistory, previewHistory, restoreHistory } from '../api/historyApi';

interface VersionHistoryOptions {
  docName: string;
  userId: string;
  ydoc: Y.Doc;
  onRestoreNotice: (message: string) => void;
}

/** Coordinates server-confirmed history, preview selection and guarded restore. */
export function useVersionHistory({ docName, userId, ydoc, onRestoreNotice }: VersionHistoryOptions) {
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [expandedGroup, setExpandedGroup] = useState<number | null>(null);
  const [previewResult, setPreviewResult] = useState<{
    id: string;
    html: string;
    fontId: EditorFontId;
    precondition: string;
  } | null>(null);
  const [previewFailure, setPreviewFailure] = useState<{ id: string; message: string } | null>(null);
  const [expandedModal, setExpandedModal] = useState(false);
  const [comparisonId, setComparisonId] = useState<string | null>(null);
  const [metadataTarget, setMetadataTarget] = useState<HistoryEntry | null>(null);
  const [onlyPinned, setOnlyPinned] = useState(false);
  const [loading, setLoading] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [restoreFailure, setRestoreFailure] = useState<string | null>(null);
  const [reviewRequired, setReviewRequired] = useState(false);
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
        setEntries((previous) => {
          const existing = new Map(previous.map((entry) => [entry.id, entry]));
          return list.map((entry) =>
            (existing.get(entry.id)?.metadataVersion ?? -1) > entry.metadataVersion ? existing.get(entry.id)! : entry,
          );
        });
        setSelectedId((current) => (list.some((item) => item.id === current) ? current : null));
        setExpandedGroup(
          (current) => current ?? (list[0] ? Math.floor(list[0].timestamp / GROUP_MS) * GROUP_MS : null),
        );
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

  useEffect(() => {
    setConfirming(false);
    setRestoreFailure(null);
    setReviewRequired(false);
    if (!selectedId) {
      setPreviewResult(null);
      setPreviewFailure(null);
      setExpandedModal(false);
      return;
    }
    const controller = new AbortController();
    setPreviewResult(null);
    setPreviewFailure(null);
    previewHistory(docName, selectedId, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setPreviewResult(result);
      })
      .catch((cause) => {
        if (!controller.signal.aborted) {
          setPreviewFailure({
            id: selectedId,
            message: cause instanceof Error ? cause.message : 'Không tải được bản xem trước',
          });
        }
      });
    return () => controller.abort();
  }, [docName, selectedId]);

  const groups = useMemo(() => {
    const grouped = new Map<number, HistoryEntry[]>();
    for (const entry of entries) {
      if (onlyPinned && !entry.pinned) continue;
      const start = Math.floor(entry.timestamp / GROUP_MS) * GROUP_MS;
      const group = grouped.get(start) ?? [];
      group.push(entry);
      grouped.set(start, group);
    }
    return [...grouped];
  }, [entries, onlyPinned]);

  const selected = entries.find((entry) => entry.id === selectedId);
  const preview = previewResult?.id === selectedId ? previewResult.html : null;
  const previewFontId = previewResult?.id === selectedId ? previewResult.fontId : DEFAULT_FONT;
  const previewError = previewFailure?.id === selectedId ? previewFailure.message : null;
  const closeModal = useCallback(() => {
    setExpandedModal(false);
    setConfirming(false);
  }, []);
  const closeComparison = useCallback(() => setComparisonId(null), []);
  const closeMetadata = useCallback(() => setMetadataTarget(null), []);
  const metadataUpdated = (result: HistoryMetadataUpdate) => {
    listRequest.current?.abort();
    listRequest.current = null;
    setLoading(false);
    const metadata = result.entry;
    if (!metadata) {
      setEntries((current) => current.filter((entry) => entry.id !== metadataTarget?.id));
      setSelectedId((current) => (current === metadataTarget?.id ? null : current));
    } else {
      setEntries((current) =>
        current.map((entry) =>
          entry.id === metadata.id && entry.metadataVersion <= metadata.metadataVersion
            ? { ...entry, ...metadata }
            : entry,
        ),
      );
    }
  };
  const requestRestore = () => {
    setRestoreFailure(null);
    setExpandedModal(true);
    setConfirming(true);
  };

  const restore = async () => {
    if (!selected || !previewResult || previewResult.id !== selected.id || restoring || reviewRequired || !confirming)
      return;
    setRestoring(true);
    try {
      await restoreHistory(docName, selected.id, userId, previewResult.precondition);
      closeModal();
      setSelectedId(null);
      await refresh();
    } catch (cause) {
      if (cause instanceof HistoryApiError) {
        if (cause.reason === 'stale-preview') setReviewRequired(true);
        if (cause.applied) onRestoreNotice(cause.message);
      }
      setConfirming(false);
      setRestoreFailure(cause instanceof Error ? cause.message : 'Khôi phục thất bại');
    } finally {
      setRestoring(false);
    }
  };

  return {
    entries,
    selectedId,
    setSelectedId,
    expandedGroup,
    setExpandedGroup,
    expandedModal,
    setExpandedModal,
    comparisonId,
    setComparisonId,
    metadataTarget,
    setMetadataTarget,
    onlyPinned,
    setOnlyPinned,
    loading,
    restoring,
    confirming,
    setConfirming,
    restoreFailure,
    reviewRequired,
    error,
    refresh,
    groups,
    selected,
    preview,
    previewFontId,
    previewError,
    closeModal,
    closeComparison,
    closeMetadata,
    metadataUpdated,
    requestRestore,
    restore,
  };
}
