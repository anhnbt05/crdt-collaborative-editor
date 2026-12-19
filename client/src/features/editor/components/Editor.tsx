import '../../history/styles/history.css';
import '../styles/editor.css';
import PanelActionButton from '../../../shared/ui/PanelActionButton';
import Button from '../../../shared/ui/Button';
import ToolbarButton from '../../../shared/ui/ToolbarButton';
import { lazy, Suspense, useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { EditorContent } from '@tiptap/react';
import { useCollaboration } from '../hooks/useCollaboration';
import { useConnectionStatus } from '../hooks/useConnectionStatus';
import { useDocumentOutline } from '../hooks/useDocumentOutline';
import { useEditorStats } from '../hooks/useEditorStats';
import Toolbar from './Toolbar';
import OutlinePanel from './OutlinePanel';
import StatusBar from './StatusBar';
import { downloadMarkdown } from '../../../shared/utils/markdown';
import { useDocumentFont } from '../hooks/useDocumentFont';
import { useEditorDrawers } from '../hooks/useEditorDrawers';
import { getEditorFontDefinition } from '../../../shared/document/fonts';
import { downloadDraftBackup, downloadRecoveryData, type DraftReference } from '../infrastructure/localDraft';
import type { ApplicationUpdate } from '../../../shared/model/applicationUpdate';
import { X } from 'lucide-react';
import { useDialogFocus } from '../../../shared/hooks/useDialogFocus';

import LoadingStatus from '../../../shared/components/LoadingStatus';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useCollaborativeEditor } from '../hooks/useCollaborativeEditor';
import { useCursorLabels } from '../hooks/useCursorLabels';
import { recoveryMessage } from '../model/recoveryMessages';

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
  const collaboration = useCollaboration({ docName, userId, userName });
  const { prepareForReload, compatibility, backups, problem, error } = collaboration;
  const recovery = recoveryMessage(problem, compatibility === 'blocked');
  useDocumentTitle(compatibility === 'allowed' ? collaboration.ydoc : null, docName, initialTitle, onTitleChange);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showBackups, setShowBackups] = useState(false);
  const blocked = compatibility === 'blocked';
  const open = blocked || showBackups;
  const liveDraft = (backup: DraftReference) => backup.database === collaboration.activeDraft?.database
    ? collaboration.ydoc ?? undefined : undefined;
  const [restoreNotice, setRestoreNotice] = useState<string | null>(null);
  useEffect(() => {
    onReloadGuardChange(prepareForReload);
    return () => onReloadGuardChange(null);
  }, [onReloadGuardChange, prepareForReload]);
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setActionError(null);
    try {
      await action();
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Không thực hiện được. Hãy thử lại.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="editor-session">
      {restoreNotice && (
        <p className="history-error" role="alert">
          {restoreNotice}
        </p>
      )}
      {(blocked || backups.length > 0) && (
        <section id="draft-backups" hidden={!open} className={blocked ? 'draft-recovery' : 'draft-recovery compact'} aria-label="Bảo vệ bản nháp">
          {blocked ? <h2>{recovery.title}</h2> : (
            <Button variant="unstyled" className="draft-toggle" onClick={() => setShowBackups(false)}>
              Bản sao lưu ({backups.length}) · Thu gọn
            </Button>
          )}
          <div>
            <p>{recovery.body}</p>
            <div className="draft-recovery-actions">
              {backups.map((backup, index) => (
                <PanelActionButton
                  key={backup.database}
                  disabled={busy}
                  onClick={() => void run(() => downloadDraftBackup(`${docTitle}-ban-sao-${index + 1}`, backup, liveDraft(backup)))}
                >
                  Tải bản sao lưu {index + 1} (.md)
                </PanelActionButton>
              ))}
              {blocked && problem !== 'storage' && problem !== 'deleted' && (
                <PanelActionButton
                  disabled={busy || appUpdate.updating}
                  onClick={() => void run(collaboration.openServerCopy)}
                >
                  Mở bản trên máy chủ
                </PanelActionButton>
              )}
              {blocked && problem !== 'deleted' && (
                <PanelActionButton
                  primary
                  disabled={busy || appUpdate.updating}
                  onClick={() => void appUpdate.update()}
                >
                  {appUpdate.updating ? 'Đang lưu và cập nhật…' : 'Cập nhật ứng dụng'}
                </PanelActionButton>
              )}
            </div>
            {backups.length > 0 && (
              <details className="draft-advanced">
                <summary>Dữ liệu khôi phục nâng cao</summary>
                <p>Tệp Yjs giữ cả nội dung mà Markdown không hỗ trợ. Dùng khi cần khôi phục kỹ thuật.</p>
                <div className="draft-recovery-actions">
                  {backups.map((backup, index) => (
                    <PanelActionButton key={backup.database} disabled={busy}
                      onClick={() => void run(() => downloadRecoveryData(docName, backup, liveDraft(backup)))}>
                      Tải dữ liệu Yjs {index + 1} (.json)
                    </PanelActionButton>
                  ))}
                </div>
              </details>
            )}
            {(error || actionError || appUpdate.error) && <p role="alert">{actionError || error || appUpdate.error}</p>}
          </div>
        </section>
      )}
      {compatibility === 'allowed' && collaboration.ydoc && collaboration.provider ? (
        <EditorWorkspace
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
  userId,
  userName,
  docName,
  docTitle,
  collaboration,
  backupsOpen,
  onToggleBackups,
  onRestoreNotice,
  floatingContent,
}: Pick<EditorProps, 'userId' | 'userName' | 'docName' | 'docTitle' | 'floatingContent'> & {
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
    ydoc,
    provider,
    userName,
    userColor,
    restoreGeneration: collaboration.activeDraft?.restoreGeneration,
    onImageError: setImageError,
    onImageUploading: setUploadingImage,
  });
  useCursorLabels(editor, fontId);

  const stats = useEditorStats(editor);
  const outline = useDocumentOutline(editor);

  if (!ydoc || !provider) {
    return <LoadingStatus>Đang khởi tạo tài liệu…</LoadingStatus>;
  }

  return (
    <div className="editor-shell" style={{ '--editor-font': getEditorFontDefinition(fontId).stack } as CSSProperties}>
      <h1 className="visually-hidden">{docTitle}</h1>
      <Toolbar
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
      />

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
              <div className="editor-content-wrapper">
                <EditorContent editor={editor} />
                {editor?.isEmpty && editor.state.doc.childCount === 1 && editor.state.doc.firstChild?.isTextblock && (
                  <div className="editor-empty-hint" aria-hidden="true">
                    <p>Bắt đầu viết nội dung của bạn…</p>
                    <span>Dùng H1 hoặc H2 để tạo mục lục cho tài liệu.</span>
                    <span>{`Dán ảnh bằng ${isMac ? '⌘V' : 'Ctrl+V'}, tối đa 5 MiB mỗi ảnh.`}</span>
                  </div>
                )}
              </div>
            </article>
          </div>
          {floatingContent}
        </div>

        {historyOpen && (
          <Suspense fallback={<HistoryPanelLoading isCompact={isCompact} onClose={() => closeDrawer('history')} />}>
            <HistoryPanel
              docName={docName}
              userId={userId}
              ydoc={ydoc}
              isCompact={isCompact}
              onClose={() => closeDrawer('history')}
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
