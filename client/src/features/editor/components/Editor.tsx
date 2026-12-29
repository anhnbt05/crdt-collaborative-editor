import '../../history/styles/history.css';
import '../styles/editor.css';
import DraftRecovery from './DraftRecovery';
import ToolbarButton from '../../../shared/ui/ToolbarButton';
import { lazy, Suspense, useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { EditorContent } from '@tiptap/react';
import { useCollaboration } from '../hooks/useCollaboration';
import { useConnectionStatus } from '../hooks/useConnectionStatus';
import { useDocumentOutline } from '../hooks/useDocumentOutline';
import { useEditorStats } from '../hooks/useEditorStats';
import Toolbar from './Toolbar';
import TableInsertLayer from './TableInsertLayer';
import OutlinePanel from './OutlinePanel';
import StatusBar from './StatusBar';
import { downloadMarkdown } from '../../../shared/utils/download';
import { useDocumentFont } from '../hooks/useDocumentFont';
import { useEditorDrawers } from '../hooks/useEditorDrawers';
import { getEditorFontDefinition } from '../../../shared/document/fonts';
import type { ApplicationUpdate } from '../../../shared/model/applicationUpdate';
import { X } from 'lucide-react';
import Button from '../../../shared/ui/Button';
import { useDialogFocus } from '../../../shared/hooks/useDialogFocus';

import LoadingStatus from '../../../shared/components/LoadingStatus';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useCollaborativeEditor } from '../hooks/useCollaborativeEditor';
import { useCursorLabels } from '../hooks/useCursorLabels';
import { useSelectionAutoScroll } from '../hooks/useSelectionAutoScroll';

const HistoryPanel = lazy(() => import('../../history/components/HistoryPanel'));

function HistoryPanelLoading({ isCompact, onClose }: { isCompact: boolean; onClose: () => void }) {
  const { dialogRef, closeRef } = useDialogFocus(onClose, isCompact);
  return (
    <div
      ref={dialogRef}
      className="history-panel"
      role="dialog"
      aria-modal={isCompact ? 'true' : 'false'}
      aria-labelledby="history-panel-title"
      aria-busy="true"
    >
      <div className="history-header">
        <div className="history-title">
          <h2 id="history-panel-title">Lịch sử phiên bản</h2>
        </div>
        <div className="history-actions">
          <ToolbarButton ref={closeRef} onClick={onClose} title="Đóng" label="Đóng lịch sử">
            <X size={15} />
          </ToolbarButton>
        </div>
      </div>
      <div className="history-body">
        <p className="history-empty" role="status">
          Đang tải lịch sử…
        </p>
      </div>
    </div>
  );
}

interface EditorProps {
  editable?: boolean;
  draftScope?: string;
  includeLegacyDrafts?: boolean;
  userId: string;
  userName: string;
  docName: string;
  docTitle: string;
  initialTitle?: string;
  onTitleChange: (title: string) => void;
  onReloadGuardChange: (guard: (() => Promise<void>) | null) => void;
  appUpdate: ApplicationUpdate;
  floatingContent?: ReactNode;
}

export default function Editor({
  editable = true,
  draftScope,
  includeLegacyDrafts,
  userId,
  userName,
  docName,
  docTitle,
  initialTitle,
  onTitleChange,
  onReloadGuardChange,
  appUpdate,
  floatingContent,
}: EditorProps) {
  const collaboration = useCollaboration({ docName, userId, userName, draftScope, includeLegacyDrafts, editable });
  const { prepareForReload, compatibility, backups } = collaboration;
  useDocumentTitle(compatibility === 'allowed' ? collaboration.ydoc : null, docName, editable ? initialTitle : undefined, onTitleChange);
  const [showBackups, setShowBackups] = useState(false);
  const [restoreNotice, setRestoreNotice] = useState<string | null>(null);
  useEffect(() => {
    onReloadGuardChange(prepareForReload);
    return () => onReloadGuardChange(null);
  }, [onReloadGuardChange, prepareForReload]);
  return (
    <div className="editor-session">
      {restoreNotice && (
        <p className="history-error" role="alert">
          {restoreNotice}
        </p>
      )}
      {(compatibility === 'blocked' || backups.length > 0) && (
        <DraftRecovery
          docName={docName}
          docTitle={docTitle}
          session={collaboration}
          appUpdate={appUpdate}
          open={showBackups}
          onClose={() => setShowBackups(false)}
        />
      )}
      {compatibility === 'allowed' && collaboration.ydoc && collaboration.provider ? (
        <EditorWorkspace
          editable={editable}
          userId={userId}
          userName={userName}
          docName={docName}
          docTitle={docTitle}
          collaboration={collaboration}
          backupsOpen={showBackups}
          onToggleBackups={() => setShowBackups(value => !value)}
          onRestoreNotice={setRestoreNotice}
          floatingContent={floatingContent}
        />
      ) : (
        compatibility === 'checking' && (
          <LoadingStatus>Đang kiểm tra tài liệu… Cần kết nối cho lần mở đầu tiên.</LoadingStatus>
        )
      )}
    </div>
  );
}

function EditorWorkspace({
  editable = true,
  userId,
  userName,
  docName,
  docTitle,
  collaboration,
  backupsOpen,
  onToggleBackups,
  onRestoreNotice,
  floatingContent,
}: Pick<EditorProps, 'userId' | 'userName' | 'docName' | 'docTitle' | 'floatingContent' | 'editable'> & {
  collaboration: ReturnType<typeof useCollaboration>;
  backupsOpen: boolean;
  onToggleBackups: () => void;
  onRestoreNotice: (message: string) => void;
}) {
  const { outlineOpen, historyOpen, isCompact, toggleDrawer, closeDrawer, closeDrawers } = useEditorDrawers();
  const isBrowserOnline = useConnectionStatus();
  const isMac = /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
  const {
    ydoc,
    provider,
    status,
    connectedUsers,
    isSynced,
    hasPendingLocalChanges,
    localSaveStatus,
    isSyncPaused,
    userColor,
    disconnect,
    reconnect,
  } = collaboration;
  const { fontId, setDocumentFont } = useDocumentFont(ydoc);
  const [imageError, setImageError] = useState<string | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);

  const editor = useCollaborativeEditor({
    docId: docName,
    editable,
    ydoc,
    provider,
    userName,
    userColor,
    restoreGeneration: collaboration.activeDraft?.restoreGeneration,
    onImageError: setImageError,
    onImageUploading: setUploadingImage,
  });
  useCursorLabels(editor, fontId);
  useSelectionAutoScroll(editor);

  const stats = useEditorStats(editor);
  const outline = useDocumentOutline(editor);

  if (!ydoc || !provider) {
    return <LoadingStatus>Đang khởi tạo tài liệu…</LoadingStatus>;
  }

  return (
    <div className="editor-shell" style={{ '--editor-font': getEditorFontDefinition(fontId).stack } as CSSProperties}>
      <h1 className="visually-hidden">{docTitle}</h1>
      {editable && <Toolbar
        editor={editor}
        fontId={fontId}
        onFontChange={setDocumentFont}
        outlineOpen={outlineOpen}
        onToggleOutline={() => toggleDrawer('outline')}
        historyOpen={historyOpen}
        onToggleHistory={() => toggleDrawer('history')}
        onExportMarkdown={() => editor && downloadMarkdown(editor.getJSON(), docTitle)}
        backupCount={collaboration.backups.length}
        backupsOpen={backupsOpen}
        onToggleBackups={onToggleBackups}
      />}
      {!editable && <div className="readonly-document-toolbar">
        <span>Chỉ xem</span>
        <Button onClick={() => toggleDrawer('outline')}>Mục lục</Button>
        <Button onClick={() => toggleDrawer('history')}>Lịch sử phiên bản</Button>
        <Button onClick={() => editor && downloadMarkdown(editor.getJSON(), docTitle)}>Tải Markdown</Button>
        {collaboration.backups.length > 0 && <Button onClick={onToggleBackups}>Bản sao lưu ({collaboration.backups.length})</Button>}
      </div>}

      {uploadingImage && (
        <p className="image-paste-notice" role="status">
          Đang tải ảnh lên…
        </p>
      )}
      {imageError && (
        <p className="image-paste-notice history-error" role="alert">
          {imageError}
        </p>
      )}

      <div className="editor-workspace">
        {isCompact && (outlineOpen || historyOpen) && (
          <div className="drawer-backdrop" onClick={closeDrawers} aria-hidden="true" />
        )}

        {outlineOpen && (
          <OutlinePanel
            editor={editor}
            headings={outline.headings}
            activeId={outline.activeId}
            isCompact={isCompact}
            onClose={() => closeDrawer('outline')}
            onNavigate={isCompact ? () => closeDrawer('outline') : undefined}
          />
        )}

        <div className="editor-canvas">
          <div className="editor-viewport">
            <article className="editor-paper">
              <TableInsertLayer editor={editable ? editor : null}>
                <EditorContent editor={editor} />
                {editable && editor?.isEmpty && editor.state.doc.childCount === 1 && editor.state.doc.firstChild?.isTextblock && (
                  <div className="editor-empty-hint" aria-hidden="true">
                    <p>Bắt đầu viết nội dung của bạn…</p>
                    <span>Dùng H1 hoặc H2 để tạo mục lục cho tài liệu.</span>
                    <span>{`Dán ảnh bằng ${isMac ? '⌘V' : 'Ctrl+V'}, tối đa 5 MiB mỗi ảnh.`}</span>
                  </div>
                )}
              </TableInsertLayer>
            </article>
          </div>
          {floatingContent}
        </div>

        {historyOpen && (
          <Suspense fallback={<HistoryPanelLoading isCompact={isCompact} onClose={() => closeDrawer('history')} />}>
            <HistoryPanel
              editable={editable}
              docName={docName}
              userId={userId}
              ydoc={ydoc}
              isCompact={isCompact}
              onClose={() => closeDrawer('history')}
              onReview={() => {
                closeDrawer('history');
                editor?.commands.focus();
              }}
              onRestoreNotice={onRestoreNotice}
            />
          </Suspense>
        )}
      </div>

      <StatusBar
        status={status}
        connectedUsers={connectedUsers}
        isSynced={isSynced}
        hasPendingLocalChanges={hasPendingLocalChanges}
        localSaveStatus={localSaveStatus}
        isSyncPaused={isSyncPaused}
        isBrowserOnline={isBrowserOnline}
        userName={userName}
        userColor={userColor}
        stats={stats}
        onDisconnect={disconnect}
        onReconnect={reconnect}
      />
    </div>
  );
}
