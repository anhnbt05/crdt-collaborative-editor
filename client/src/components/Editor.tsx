import { lazy, Suspense, useEffect, useState, type CSSProperties } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCursor from '@tiptap/extension-collaboration-cursor';
import TextAlign from '@tiptap/extension-text-align';
import { useCollaboration } from '../hooks/useCollaboration';
import { useConnectionStatus } from '../hooks/useConnectionStatus';
import { useDocumentOutline } from '../hooks/useDocumentOutline';
import { useEditorStats } from '../hooks/useEditorStats';
import Toolbar from './Toolbar';
import OutlinePanel from './OutlinePanel';
import StatusBar from './StatusBar';
import { downloadMarkdown } from '../utils/markdown';
import { FontSize } from '../extensions/fontSize';
import { PreserveTypingMarks } from '../extensions/preserveTypingMarks';
import { useDocumentFont } from '../hooks/useDocumentFont';
import { useEditorDrawers } from '../hooks/useEditorDrawers';
import { getEditorFontDefinition } from '../document/fonts';
import { downloadDraftBackup } from '../utils/localDraft';
import type { useAppUpdate } from '../hooks/useAppUpdate';
import { getDocumentTitle } from '../utils/documentName';
import { DocumentImage } from '../extensions/documentImage';
import { uploadDocumentImage } from '../utils/uploadImage';

const HistoryPanel = lazy(() => import('./HistoryPanel'));

interface EditorProps {
  userId: string;
  userName: string;
  docName: string;
  docTitle: string;
  initialTitle?: string;
  onTitleChange: (title: string) => void;
  onReloadGuardChange: (guard: (() => Promise<void>) | null) => void;
  appUpdate: ReturnType<typeof useAppUpdate>;
}

export default function Editor({ userId, userName, docName, docTitle, initialTitle, onTitleChange, onReloadGuardChange, appUpdate }: EditorProps) {
  const collaboration = useCollaboration({ docName, userId, userName });
  const { prepareForReload, compatibility, backups, problem, error } = collaboration;
  useEffect(() => {
    if (compatibility !== 'allowed' || !collaboration.ydoc) return;
    const settings = collaboration.ydoc.getMap<string>('documentSettings');
    if (initialTitle && !settings.has('title')) settings.set('title', initialTitle);
    const updateTitle = () => onTitleChange(settings.get('title') || getDocumentTitle(docName));
    updateTitle();
    settings.observe(updateTitle);
    return () => settings.unobserve(updateTitle);
  }, [compatibility, collaboration.ydoc, initialTitle, onTitleChange, docName]);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [restoreNotice, setRestoreNotice] = useState<string | null>(null);
  useEffect(() => {
    onReloadGuardChange(prepareForReload);
    return () => onReloadGuardChange(null);
  }, [onReloadGuardChange, prepareForReload]);
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setActionError(null);
    try { await action(); }
    catch (cause) { setActionError(cause instanceof Error ? cause.message : 'Không thực hiện được. Hãy thử lại.'); }
    finally { setBusy(false); }
  };
  return (
    <div className="editor-session">
      {restoreNotice && <p className="history-error" role="alert">{restoreNotice}</p>}
      {(compatibility === 'blocked' || backups.length > 0) && (
        <section className="draft-recovery" aria-label="Bảo vệ bản nháp">
          <h2>{compatibility === 'blocked' ? (problem === 'restore' ? 'Tài liệu đã được khôi phục' : problem === 'server' ? 'Cần cập nhật để tiếp tục' : 'Bản nháp cần được giữ riêng') : 'Bản nháp cũ vẫn được giữ'}</h2>
          <p>{problem === 'restore'
            ? 'Bản nháp này thuộc mốc trước khi tài liệu được khôi phục. Đồng bộ đã dừng để giữ nội dung của bạn. Hãy tải sao lưu hoặc mở bản hiện tại trên máy chủ; bản nháp cũ vẫn được giữ riêng.'
            : problem === 'server'
            ? 'Bản ứng dụng này không còn phù hợp với tài liệu. Chỉnh sửa và đồng bộ đã dừng. Hãy cập nhật ứng dụng; bản nháp của bạn được giữ riêng.'
            : 'Bản nháp cũ chưa được nhập vào tài liệu chung. Bạn có thể tải bản sao lưu đầy đủ để phục hồi sau.'}</p>
          <div className="draft-recovery-actions">
            {backups.map((backup, index) => (
              <button type="button" className="release-copy-btn" key={backup.database} disabled={busy}
                onClick={() => void run(() => downloadDraftBackup(docName, backup,
                  backup.database === collaboration.activeDraft?.database ? collaboration.ydoc ?? undefined : undefined))}>Tải bản sao lưu {index + 1}</button>
            ))}
            {compatibility === 'blocked' && problem !== 'storage' && (
              <button type="button" className="release-copy-btn" disabled={busy || appUpdate.updating}
                onClick={() => void run(collaboration.openServerCopy)}>Mở bản trên máy chủ</button>
            )}
            {compatibility === 'blocked' && (
              <button type="button" className="release-update-btn" disabled={busy || appUpdate.updating}
                onClick={() => void appUpdate.update()}>{appUpdate.updating ? 'Đang lưu và cập nhật…' : 'Cập nhật ứng dụng'}</button>
            )}
          </div>
          {(error || actionError || appUpdate.error) && <p role="alert">{actionError || error || appUpdate.error}</p>}
        </section>
      )}
      {compatibility === 'allowed' && collaboration.ydoc && collaboration.provider
        ? <EditorWorkspace userId={userId} userName={userName} docName={docName} docTitle={docTitle} collaboration={collaboration} onRestoreNotice={setRestoreNotice} />
        : compatibility === 'checking' && <div className="editor-loading" role="status">Đang kiểm tra tài liệu… Cần kết nối cho lần mở đầu tiên.</div>}
    </div>
  );
}

function EditorWorkspace({ userId, userName, docName, docTitle, collaboration, onRestoreNotice }: Pick<EditorProps, 'userId' | 'userName' | 'docName' | 'docTitle'> & {
  collaboration: ReturnType<typeof useCollaboration>;
  onRestoreNotice: (message: string) => void;
}) {
  const { outlineOpen, historyOpen, isCompact, toggleDrawer, closeDrawer, closeDrawers } = useEditorDrawers();
  const isBrowserOnline = useConnectionStatus();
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

  const editor = useEditor(
    {
      immediatelyRender: false,
      extensions: [
        StarterKit.configure({
          // Tiptap history disabled: Collaboration extension supplies Yjs-based undo/redo.
          history: false,
        }),
        FontSize,
        PreserveTypingMarks,
        DocumentImage.configure({
          upload: (file, signal) => uploadDocumentImage(docName, collaboration.activeDraft?.restoreGeneration, file, signal),
          onError: setImageError,
          onUploading: setUploadingImage,
        }),
        TextAlign.configure({ types: ['paragraph', 'heading'] }),
        ...(ydoc
          ? [
              Collaboration.configure({
                document: ydoc,
              }),
            ]
          : []),
        ...(provider
          ? [
              CollaborationCursor.configure({
                provider,
                user: {
                  name: userName,
                  color: userColor,
                },
              }),
            ]
          : []),
      ],
      editorProps: {
        attributes: {
          class: 'tiptap-editor',
          role: 'textbox',
          'aria-label': 'Nội dung tài liệu',
          'aria-multiline': 'true',
          'aria-placeholder': 'Bắt đầu viết nội dung của bạn…',
        },
      },
    },
    [ydoc, provider],
  );

  useEffect(() => {
    if (editor && !editor.isDestroyed && provider) {
      editor.commands.updateUser?.({ name: userName, color: userColor });
    }
  }, [editor, provider, userName, userColor]);

  useEffect(() => {
    if (!editor) return;
    const content = editor.view.dom;
    const viewport = content.closest('.editor-viewport');
    if (!viewport) return;
    let frame: number | null = null;
    const positionLabels = () => {
      frame = null;
      const bounds = content.getBoundingClientRect();
      const positions = [...content.querySelectorAll<HTMLElement>('.collaboration-cursor__label')].map((label) => {
        const rect = label.getBoundingClientRect();
        const previousShift = Number.parseFloat(label.style.getPropertyValue('--cursor-label-shift-x')) || 0;
        const shift = Math.max(bounds.left + 8 - rect.left + previousShift,
          Math.min(0, bounds.right - 8 - rect.right + previousShift));
        return { label, shift };
      });
      for (const { label, shift } of positions) label.style.setProperty('--cursor-label-shift-x', `${shift}px`);
    };
    const schedule = () => {
      if (frame === null) frame = window.requestAnimationFrame(positionLabels);
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(viewport);
    observer.observe(content);
    editor.on('transaction', schedule);
    document.fonts.addEventListener('loadingdone', schedule);
    schedule();
    return () => {
      observer.disconnect();
      editor.off('transaction', schedule);
      document.fonts.removeEventListener('loadingdone', schedule);
      if (frame !== null) window.cancelAnimationFrame(frame);
    };
  }, [editor, fontId]);

  const stats = useEditorStats(editor);
  const outline = useDocumentOutline(editor);

  if (!ydoc || !provider) {
    return <div className="editor-loading" role="status">Đang khởi tạo tài liệu…</div>;
  }

  return (
    <div className="editor-shell" style={{ '--editor-font': getEditorFontDefinition(fontId).stack } as CSSProperties}>
      <Toolbar
        editor={editor}
        fontId={fontId}
        onFontChange={setDocumentFont}
        outlineOpen={outlineOpen}
        onToggleOutline={() => toggleDrawer('outline')}
        historyOpen={historyOpen}
        onToggleHistory={() => toggleDrawer('history')}
        onExportMarkdown={() => editor && downloadMarkdown(editor.getJSON(), docTitle)}
      />

      {uploadingImage && <p className="image-paste-notice" role="status">Đang tải ảnh lên…</p>}
      {imageError && <p className="image-paste-notice history-error" role="alert">{imageError}</p>}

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

        <div className="editor-viewport">
          <article className="editor-paper">
            <div className="editor-content-wrapper">
              <EditorContent editor={editor} />
              {editor?.isEmpty && (
                <div className="editor-empty-hint" aria-hidden="true">
                  <p>Bắt đầu viết nội dung của bạn…</p>
                  <span>Dùng H1 hoặc H2 để tạo mục lục cho tài liệu.</span>
                  <span>Dán ảnh bằng Ctrl+V hoặc ⌘V, tối đa 5 MiB mỗi ảnh.</span>
                </div>
              )}
            </div>
          </article>
        </div>

        {historyOpen && (
          <Suspense fallback={<aside className="history-panel history-panel-loading" role="status">Đang tải lịch sử…</aside>}>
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
