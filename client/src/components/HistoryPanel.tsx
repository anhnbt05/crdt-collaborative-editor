import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Y from 'yjs';
import { ChevronDown, ChevronRight, GitCompareArrows, Maximize2, Pin, RefreshCw, RotateCcw, X } from 'lucide-react';
import HistoryPreviewFrame from './history/HistoryPreviewFrame';
import HistoryPreviewModal from './history/HistoryPreviewModal';
import HistoryComparisonModal from './history/HistoryComparisonModal';
import HistoryMetadataModal from './history/HistoryMetadataModal';
import type { HistoryMetadataUpdate } from '../../../shared/historyMetadata';
import { formatDate, formatTime, GROUP_MS, type HistoryEntry } from './history/historyModel';
import { DEFAULT_FONT, EditorFontId, resolveEditorFontId } from '../document/fonts';
import { useDialogFocus } from '../hooks/useDialogFocus';

interface HistoryPanelProps {
  docName: string;
  userId: string;
  ydoc: Y.Doc;
  onClose: () => void;
  onRestoreNotice: (message: string) => void;
  isCompact?: boolean;
  readOnly?: boolean;
}

export default function HistoryPanel({ docName, userId, ydoc, onClose, onRestoreNotice, isCompact = false, readOnly = false }: HistoryPanelProps) {
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [expandedGroup, setExpandedGroup] = useState<number | null>(null);
  const [previewResult, setPreviewResult] = useState<{ id: string; html: string; fontId: EditorFontId; precondition: string } | null>(null);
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
  const { dialogRef, closeRef } = useDialogFocus(onClose, isCompact);

  const refresh = useCallback(async (showLoading = true) => {
    listRequest.current?.abort();
    const controller = new AbortController();
    listRequest.current = controller;
    if (showLoading) setLoading(true);
    try {
      const response = await fetch(`/api/history?doc=${encodeURIComponent(docName)}`, { signal: controller.signal });
      if (!response.ok) throw new Error('Không tải được lịch sử phiên bản');
      const list = await response.json() as HistoryEntry[];
      if (controller.signal.aborted) return;
      setEntries((previous) => {
        const existing = new Map(previous.map((entry) => [entry.id, entry]));
        return list.map((entry) => (existing.get(entry.id)?.metadataVersion ?? -1) > entry.metadataVersion ? existing.get(entry.id)! : entry);
      });
      setSelectedId((current) => list.some((item) => item.id === current) ? current : null);
      setExpandedGroup((current) => current ?? (list[0] ? Math.floor(list[0].timestamp / GROUP_MS) * GROUP_MS : null));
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
  }, [docName]);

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
    const onProfileChange = () => { void refresh(); };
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
    fetch(`/api/history/preview?doc=${encodeURIComponent(docName)}&id=${encodeURIComponent(selectedId)}`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error('Không tải được bản xem trước');
        return response.json() as Promise<{ found: boolean; html?: string; fontId?: string; precondition?: string }>;
      })
      .then((result) => {
        if (controller.signal.aborted) return;
        if (!result.found || !result.precondition) throw new Error('Phiên bản này không còn tồn tại');
        setPreviewResult({ id: selectedId, html: result.html ?? '', fontId: resolveEditorFontId(result.fontId), precondition: result.precondition });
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
  const closeModal = useCallback(() => { setExpandedModal(false); setConfirming(false); }, []);
  const closeComparison = useCallback(() => setComparisonId(null), []);
  const closeMetadata = useCallback(() => setMetadataTarget(null), []);
  const metadataUpdated = (result: HistoryMetadataUpdate) => {
    listRequest.current?.abort();
    listRequest.current = null;
    setLoading(false);
    const metadata = result.entry;
    if (!metadata) {
      setEntries((current) => current.filter((entry) => entry.id !== metadataTarget?.id));
      setSelectedId((current) => current === metadataTarget?.id ? null : current);
    } else {
      setEntries((current) => current.map((entry) => entry.id === metadata.id && entry.metadataVersion <= metadata.metadataVersion ? { ...entry, ...metadata } : entry));
    }
  };
  const requestRestore = () => { setExpandedModal(true); setConfirming(true); };
  const reviewLiveDocument = () => {
    closeModal();
    onClose();
    document.querySelector<HTMLElement>('.tiptap-editor')?.focus();
  };

  const restore = async () => {
    if (!selected || !previewResult || previewResult.id !== selected.id || restoring || reviewRequired || !confirming) return;
    setRestoring(true);
    try {
      const response = await fetch('/api/history/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ docName, id: selected.id, userId, contract: __COLLABORATION_CONTRACT__, precondition: previewResult.precondition }),
      });
      const result = await response.json() as { applied?: boolean; error?: string };
      if (response.status === 409 && result.error === 'stale-preview') {
        setReviewRequired(true);
        throw new Error('Tài liệu chung có thay đổi mới. Hãy xem lại trước khi xác nhận khôi phục lần nữa.');
      }
      if (!response.ok || !result.applied) {
        if (result.applied) {
          const message = 'Nội dung đã được khôi phục, nhưng chưa ghi được dấu lịch sử. Hãy kiểm tra bản trên máy chủ trước khi thử lại.';
          onRestoreNotice(message);
          throw new Error(message);
        }
        throw new Error('Không thể khôi phục phiên bản đã chọn');
      }
      closeModal();
      setSelectedId(null);
      await refresh();
    } catch (cause) {
      setConfirming(false);
      setRestoreFailure(cause instanceof Error ? cause.message : 'Khôi phục thất bại');
    } finally {
      setRestoring(false);
    }
  };

  return (
    <>
      <aside
        ref={dialogRef}
        className="history-panel"
        role="dialog"
        aria-modal={isCompact ? 'true' : 'false'}
        aria-labelledby="history-panel-title"
      >
        <div className="history-header">
          <div className="history-title"><h3 id="history-panel-title">Lịch sử phiên bản</h3><span className="history-count">{entries.length}</span></div>
          <div className="history-actions">
            <button type="button" className="toolbar-btn" onClick={() => void refresh()} disabled={loading}
              title="Làm mới" aria-label="Làm mới lịch sử"><RefreshCw size={14} /></button>
            <button ref={closeRef} type="button" className="toolbar-btn" onClick={onClose} title="Đóng" aria-label="Đóng lịch sử"><X size={15} /></button>
          </div>
        </div>
        <div className="history-body">
          {error && <p className="history-error" role="alert">{error}</p>}
          <label className="history-pin-filter"><input type="checkbox" checked={onlyPinned} onChange={(event) => {
            setOnlyPinned(event.target.checked);
            const first = entries.find((entry) => !event.target.checked || entry.pinned);
            if (first) setExpandedGroup(Math.floor(first.timestamp / GROUP_MS) * GROUP_MS);
          }} />Chỉ hiện bản ghim <span>{entries.filter((entry) => entry.pinned).length}/20</span></label>
          <div className="history-list">
            {onlyPinned && !entries.some((entry) => entry.pinned) && <p className="history-empty" role="status">Chưa có bản ghim.</p>}
            {entries.length === 0 && !error && <p className="history-empty" role="status">
              {loading ? 'Đang tải lịch sử…' : 'Chưa có phiên bản. Lịch sử tự cập nhật sau khi nội dung được lưu.'}
            </p>}
            {groups.map(([start, versions]) => (
              <section className="history-group" key={start}>
                <button type="button" className="history-group-trigger" aria-expanded={expandedGroup === start}
                  onClick={() => setExpandedGroup(expandedGroup === start ? null : start)}>
                  {expandedGroup === start ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  <span className="history-group-label">
                    <strong>{formatDate(start)}</strong>
                    <span>{formatTime(start)} – {formatTime(start + GROUP_MS)}</span>
                  </span>
                  <span className="history-group-count">{versions.length} bản</span>
                </button>
                {expandedGroup === start && (
                  <ul className="history-version-list">
                    {versions.map((entry) => (
                      <li key={entry.id}>
                        <button type="button" className={`history-version ${selectedId === entry.id ? 'is-selected' : ''}`}
                          onClick={() => { closeModal(); setSelectedId(entry.id); }} aria-pressed={selectedId === entry.id}>
                          <span className="history-version-dot" aria-hidden="true" />
                          <span className="history-version-info">
                            <span className="history-version-top">
                              <time className="history-version-time" dateTime={new Date(entry.timestamp).toISOString()}>{formatTime(entry.timestamp)}</time>
                              {entry.kind === 'restore' && <span className="history-version-badge">Khôi phục</span>}
                            </span>
                            {entry.name && <span className="history-version-name">{entry.name}</span>}
                            {entry.pinned && <span className="history-pin-label"><Pin size={11} aria-hidden="true" /> Đã ghim</span>}
                            <span className="history-version-author">{entry.authors.join(', ') || 'Người dùng không rõ'}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </div>
          {selected && (
            <section className="history-preview">
              <div className="history-preview-heading">
                <div className="history-preview-title">
                  <strong>Bản xem trước · Chỉ đọc</strong>
                  {selected.name && <span className="history-version-name">{selected.name}</span>}
                  {selected.pinned && <span className="history-pin-label">Đã ghim</span>}
                  <span className="history-preview-meta">
                    <time dateTime={new Date(selected.timestamp).toISOString()}>{formatTime(selected.timestamp)} · {formatDate(selected.timestamp)}</time>
                    <span>{(selected.size / 1024).toFixed(1)} KB</span>
                  </span>
                </div>
                <button type="button" className="history-expand-btn" onClick={() => setExpandedModal(true)}
                  disabled={preview === null} title="Xem toàn trang" aria-label="Xem toàn trang">
                  <Maximize2 size={13} />
                </button>
              </div>
              {!readOnly && <button type="button" className="history-restore-btn history-compare-btn" onClick={() => setMetadataTarget(selected)} disabled={restoring}>Đặt tên và ghim</button>}
              <div className="history-preview-frame">
                {preview === null ? (
                  <p className="history-preview-loading" role={previewError ? 'alert' : undefined}>
                    {previewError ?? 'Đang tải bản xem trước…'}
                  </p>
                ) : (
                  <HistoryPreviewFrame html={preview} fontId={previewFontId} title="Nội dung phiên bản đã chọn" />
                )}
              </div>
              {restoreFailure && <p className="history-error" role="alert">{restoreFailure}</p>}
              {reviewRequired && !readOnly && <button type="button" className="history-restore-btn" onClick={reviewLiveDocument}>Xem lại thay đổi</button>}
              <button type="button" className="history-restore-btn history-compare-btn" onClick={() => setComparisonId(selected.id)} disabled={restoring}>
                <GitCompareArrows size={14} /> So sánh phiên bản
              </button>
              {!readOnly && <button type="button" className="history-restore-btn" onClick={requestRestore}
                disabled={preview === null || restoring || reviewRequired}>
                <RotateCcw size={13} /> {restoring ? 'Đang khôi phục…' : 'Khôi phục phiên bản này'}
              </button>}
            </section>
          )}
        </div>
      </aside>
      {expandedModal && selected && preview !== null && (
        <HistoryPreviewModal entry={selected} html={preview} fontId={previewFontId} restoring={restoring}
          confirming={confirming} error={restoreFailure} reviewRequired={reviewRequired}
          onReview={reviewLiveDocument} onCancel={() => setConfirming(false)} onConfirm={() => void restore()}
          onClose={closeModal} onRestore={requestRestore} />
      )}
      {comparisonId && <HistoryComparisonModal key={docName} docName={docName} entries={entries} initialId={comparisonId} onClose={closeComparison} />}
      {metadataTarget && <HistoryMetadataModal key={`${docName}:${metadataTarget.id}`} docName={docName} entry={metadataTarget} onUpdated={metadataUpdated} onClose={closeMetadata} />}
    </>
  );
}
