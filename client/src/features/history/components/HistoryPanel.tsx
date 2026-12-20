import { useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import type * as Y from 'yjs';
import { useDialogFocus } from '../../../shared/hooks/useDialogFocus';
import ToolbarButton from '../../../shared/ui/ToolbarButton';
import { useVersionHistory } from '../hooks/useVersionHistory';
import type { HistoryEntry } from '../model/historyModel';
import HistoryComparisonModal from './HistoryComparisonModal';
import HistoryMetadataModal from './HistoryMetadataModal';
import HistoryPreview from './HistoryPreview';
import HistoryVersionList from './HistoryVersionList';
import '../styles/history.css';

interface HistoryPanelProps {
  editable?: boolean;
  docName: string;
  userId: string;
  ydoc: Y.Doc;
  onClose: () => void;
  onReview: () => void;
  onRestoreNotice: (message: string) => void;
  isCompact?: boolean;
}

export default function HistoryPanel({
  editable = true,
  docName,
  userId,
  ydoc,
  onClose,
  onReview,
  onRestoreNotice,
  isCompact = false,
}: HistoryPanelProps) {
  const history = useVersionHistory(docName, ydoc);
  const { entries, selected, loading } = history;
  const [comparisonId, setComparisonId] = useState<string | null>(null);
  const [metadataTarget, setMetadataTarget] = useState<HistoryEntry | null>(null);
  const { dialogRef, closeRef } = useDialogFocus(onClose, isCompact);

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
            <ToolbarButton
              onClick={() => void history.refresh()}
              disabled={loading}
              title="Làm mới"
              label="Làm mới lịch sử"
            >
              <RefreshCw size={14} />
            </ToolbarButton>
            <ToolbarButton ref={closeRef} onClick={onClose} title="Đóng" label="Đóng lịch sử">
              <X size={15} />
            </ToolbarButton>
          </div>
        </div>
        <div className="history-body">
          <HistoryVersionList
            entries={entries}
            selectedId={selected?.id}
            onSelect={history.selectVersion}
            loading={loading}
            error={history.error}
          />
          {selected && (
            <HistoryPreview
              key={`${docName}:${selected.id}`}
              editable={editable}
              entry={selected}
              docName={docName}
              userId={userId}
              onEditMetadata={() => setMetadataTarget(selected)}
              onCompare={() => setComparisonId(selected.id)}
              onRestored={history.restored}
              onRestoreNotice={onRestoreNotice}
              onReview={onReview}
            />
          )}
        </div>
      </div>
      {comparisonId && (
        <HistoryComparisonModal
          key={docName}
          docName={docName}
          entries={entries}
          initialId={comparisonId}
          onClose={() => setComparisonId(null)}
        />
      )}
      {metadataTarget && (
        <HistoryMetadataModal
          key={`${docName}:${metadataTarget.id}`}
          docName={docName}
          entry={metadataTarget}
          onUpdated={(result) => history.metadataUpdated(metadataTarget.id, result)}
          onClose={() => setMetadataTarget(null)}
        />
      )}
    </>
  );
}
