import '../styles/history.css';
import HistoryActionButton from './HistoryActionButton';
import Button from '../../../shared/ui/Button';
import ToolbarButton from '../../../shared/ui/ToolbarButton';
import type * as Y from 'yjs';
import { ChevronDown, ChevronRight, GitCompareArrows, Maximize2, Pin, RefreshCw, RotateCcw, X } from 'lucide-react';
import HistoryPreviewFrame from './HistoryPreviewFrame';
import HistoryPreviewModal from './HistoryPreviewModal';
import HistoryComparisonModal from './HistoryComparisonModal';
import HistoryMetadataModal from './HistoryMetadataModal';
import { MAX_PINNED_SNAPSHOTS } from '../../../../../shared/historyMetadata';
import { formatDate, formatTime, GROUP_MS } from '../model/historyModel';
import { useDialogFocus } from '../../../shared/hooks/useDialogFocus';
import { useVersionHistory } from '../hooks/useVersionHistory';

interface HistoryPanelProps {
  docName: string;
  userId: string;
  ydoc: Y.Doc;
  onClose: () => void;
  onRestoreNotice: (message: string) => void;
  isCompact?: boolean;
}

export default function HistoryPanel({
  docName,
  userId,
  ydoc,
  onClose,
  onRestoreNotice,
  isCompact = false,
}: HistoryPanelProps) {
  const {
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
  } = useVersionHistory({ docName, userId, ydoc, onRestoreNotice });
  const { dialogRef, closeRef } = useDialogFocus(onClose, isCompact);
  const reviewLiveDocument = () => {
    closeModal();
    onClose();
    document.querySelector<HTMLElement>('.tiptap-editor')?.focus();
  };

  return (
    <>
      <div
        ref={dialogRef}
        className="history-panel"
        role="dialog"
        aria-modal={isCompact ? 'true' : 'false'}
        aria-labelledby="history-panel-title"
      >
        <div className="history-header">
          <div className="history-title">
            <h2 id="history-panel-title">Lịch sử phiên bản</h2>
            <span className="history-count">{entries.length}</span>
          </div>
          <div className="history-actions">
            <ToolbarButton onClick={() => void refresh()} disabled={loading} title="Làm mới" label="Làm mới lịch sử">
              <RefreshCw size={14} />
            </ToolbarButton>
            <ToolbarButton ref={closeRef} onClick={onClose} title="Đóng" label="Đóng lịch sử">
              <X size={15} />
            </ToolbarButton>
          </div>
        </div>
        <div className="history-body">
          {error && (
            <p className="history-error" role="alert">
              {error}
            </p>
          )}
          <label className="history-pin-filter">
            <input
              type="checkbox"
              checked={onlyPinned}
              onChange={(event) => {
                setOnlyPinned(event.target.checked);
                const first = entries.find((entry) => !event.target.checked || entry.pinned);
                if (first) setExpandedGroup(Math.floor(first.timestamp / GROUP_MS) * GROUP_MS);
              }}
            />
            Chỉ hiện bản ghim{' '}
            <span>
              {entries.filter((entry) => entry.pinned).length}/{MAX_PINNED_SNAPSHOTS}
            </span>
          </label>
          <div className="history-list">
            {onlyPinned && !entries.some((entry) => entry.pinned) && (
              <p className="history-empty" role="status">
                Chưa có bản ghim.
              </p>
            )}
            {entries.length === 0 && !error && (
              <p className="history-empty" role="status">
                {loading ? 'Đang tải lịch sử…' : 'Chưa có phiên bản. Lịch sử tự cập nhật sau khi nội dung được lưu.'}
              </p>
            )}
            {groups.map(([start, versions]) => (
              <section className="history-group" key={start}>
                <Button
                  variant="unstyled"
                  className="history-group-trigger"
                  aria-expanded={expandedGroup === start}
                  onClick={() => setExpandedGroup(expandedGroup === start ? null : start)}
                >
                  {expandedGroup === start ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  <span className="history-group-label">
                    <strong>{formatDate(start)}</strong>
                    <span>
                      Từ {formatTime(start)} đến {formatTime(start + GROUP_MS)}
                    </span>
                  </span>
                  <span className="history-group-count">{versions.length} bản</span>
                </Button>
                {expandedGroup === start && (
                  <ul className="history-version-list">
                    {versions.map((entry) => (
                      <li key={entry.id}>
                        <Button
                          variant="unstyled"
                          data-version-id={entry.id}
                          className={`history-version ${selectedId === entry.id ? 'is-selected' : ''}`}
                          onClick={() => {
                            closeModal();
                            setSelectedId(entry.id);
                          }}
                          aria-pressed={selectedId === entry.id}
                        >
                          <span className="history-version-dot" aria-hidden="true" />
                          <span className="history-version-info">
                            <span className="history-version-top">
                              <time className="history-version-time" dateTime={new Date(entry.timestamp).toISOString()}>
                                {formatTime(entry.timestamp)}
                              </time>
                              {entry.kind === 'restore' && <span className="history-version-badge">Khôi phục</span>}
                            </span>
                            {entry.name && <span className="history-version-name">{entry.name}</span>}
                            {entry.pinned && (
                              <span className="history-pin-label">
                                <Pin size={11} aria-hidden="true" /> Đã ghim
                              </span>
                            )}
                            <span className="history-version-author">
                              {entry.authors.join(', ') || 'Người dùng không rõ'}
                            </span>
                          </span>
                        </Button>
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
                  <strong>Bản xem trước (Chỉ xem)</strong>
                  {selected.name && <span className="history-version-name">{selected.name}</span>}
                  {selected.pinned && <span className="history-pin-label">Đã ghim</span>}
                  <span className="history-preview-meta">
                    <time dateTime={new Date(selected.timestamp).toISOString()}>
                      {formatTime(selected.timestamp)} ngày {formatDate(selected.timestamp)}
                    </time>
                    <span>{(selected.size / 1024).toFixed(1)} KB</span>
                  </span>
                </div>
                <Button
                  variant="unstyled"
                  className="history-expand-btn"
                  onClick={() => setExpandedModal(true)}
                  disabled={preview === null}
                  title="Xem toàn trang"
                  aria-label="Xem toàn trang"
                >
                  <Maximize2 size={13} />
                </Button>
              </div>
              <HistoryActionButton secondary onClick={() => setMetadataTarget(selected)} disabled={restoring}>
                Đặt tên và ghim
              </HistoryActionButton>
              <div className="history-preview-frame">
                {preview === null ? (
                  <p className="history-preview-loading" role={previewError ? 'alert' : undefined}>
                    {previewError ?? 'Đang tải bản xem trước…'}
                  </p>
                ) : (
                  <HistoryPreviewFrame html={preview} fontId={previewFontId} title="Nội dung phiên bản đã chọn" />
                )}
              </div>
              {restoreFailure && (
                <p className="history-error" role="alert">
                  {restoreFailure}
                </p>
              )}
              {reviewRequired && (
                <HistoryActionButton onClick={reviewLiveDocument}>Xem lại thay đổi</HistoryActionButton>
              )}
              <HistoryActionButton secondary onClick={() => setComparisonId(selected.id)} disabled={restoring}>
                <GitCompareArrows size={14} /> So sánh phiên bản
              </HistoryActionButton>
              <HistoryActionButton onClick={requestRestore} disabled={preview === null || restoring || reviewRequired}>
                <RotateCcw size={13} /> {restoring ? 'Đang khôi phục…' : 'Khôi phục phiên bản này'}
              </HistoryActionButton>
            </section>
          )}
        </div>
      </div>
      {expandedModal && selected && preview !== null && (
        <HistoryPreviewModal
          entry={selected}
          html={preview}
          fontId={previewFontId}
          restoring={restoring}
          confirming={confirming}
          error={restoreFailure}
          reviewRequired={reviewRequired}
          onReview={reviewLiveDocument}
          onCancel={() => setConfirming(false)}
          onConfirm={() => void restore()}
          onClose={closeModal}
          onRestore={requestRestore}
        />
      )}
      {comparisonId && (
        <HistoryComparisonModal
          key={docName}
          docName={docName}
          entries={entries}
          initialId={comparisonId}
          onClose={closeComparison}
        />
      )}
      {metadataTarget && (
        <HistoryMetadataModal
          key={`${docName}:${metadataTarget.id}`}
          docName={docName}
          entry={metadataTarget}
          onUpdated={metadataUpdated}
          onClose={closeMetadata}
        />
      )}
    </>
  );
}
