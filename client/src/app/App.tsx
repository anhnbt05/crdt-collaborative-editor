import Button from '../shared/ui/Button';
import Dialog from '../shared/ui/Dialog';
import { useDialogFocus } from '../shared/hooks/useDialogFocus';
import { AccessProvider } from '../features/access/components/AccessProvider';
import { AccountPanel } from '../features/access/components/AccountPanel';
import { SharePanel } from '../features/access/components/SharePanel';
import { CommentsPanel } from '../features/access/components/CommentsPanel';
import { useDocumentAccess } from '../features/access/hooks/useDocumentAccess';
import { useAccessSession } from '../shared/access/session';
import { canEdit } from '../../../shared/access';
import { lazy, Suspense, useCallback, useRef, useState } from 'react';
import { ThemeProvider } from '../shared/theme/ThemeContext';
import { useSessionParams } from './hooks/useSessionParams';
import AppHeader from './components/AppHeader';
import LoadingStatus from '../shared/components/LoadingStatus';
import { useAppUpdate } from './hooks/useAppUpdate';
import Welcome from '../features/home/components/Welcome';
import AssistantPanel from '../features/ai/components/AssistantPanel';
import DemoNotice from './components/DemoNotice';
import { usePageMetadata } from '../shared/hooks/usePageMetadata';

const Editor = lazy(() => import('../features/editor/components/Editor'));
const AdminPage = lazy(() => import('../features/admin/components/AdminPage'));
const aiEnabled = import.meta.env.VITE_AI_ENABLED === 'true'
  || (import.meta.env.DEV && import.meta.env.VITE_AI_ENABLED !== 'false');

function Workspace() {
  const { userId, userName, docName, docTitle, initialTitle, setDocTitle, renameUser, switchDoc, buildShareUrl } = useSessionParams();
  const { session } = useAccessSession();
  const documentAccess = useDocumentAccess(docName, session);
  const [panel, setPanel] = useState<'account' | 'share' | 'comments' | null>(null);
  const { dialogRef, closeRef } = useDialogFocus(() => setPanel(null), panel !== null);
  const role = documentAccess?.access?.role;
  const editable = role ? canEdit(role) : false;
  const reloadGuard = useRef<(() => Promise<void>) | null>(null);
  const setReloadGuard = useCallback((guard: (() => Promise<void>) | null) => { reloadGuard.current = guard; }, []);
  const beforeReload = useCallback(async () => {
    if (!docName) return;
    const guard = reloadGuard.current;
    if (!guard) throw new Error('Tài liệu chưa sẵn sàng để lưu.');
    await guard();
    if (reloadGuard.current !== guard) throw new Error('Tài liệu đã thay đổi. Hãy thử cập nhật lại.');
  }, [docName]);
  const appUpdate = useAppUpdate(beforeReload);
  const visibleTitle = role ? docTitle : 'Tài liệu';
  usePageMetadata(docName, visibleTitle);
  const assistant = aiEnabled && <AssistantPanel />;

  return (
    <div className={docName ? 'app-shell' : 'app-shell is-home'}>
      <AppHeader
        userName={session.account?.name ?? (session.enabled ? 'Đăng nhập' : userName)}
        docName={docName}
        docTitle={visibleTitle}
        onRenameUser={renameUser}
        onSwitchDoc={switchDoc}
        onGoHome={() => switchDoc('')}
        onCopyShareUrl={buildShareUrl}
        onAccount={session.enabled ? () => setPanel('account') : undefined}
        onShare={session.enabled && role ? () => setPanel('share') : undefined}
        onComments={session.enabled && role ? () => setPanel('comments') : undefined}
        appUpdate={appUpdate}
      />
      <main className="app-main">
        <DemoNotice authenticated={session.enabled} />
        {session.enabled && (!docName && !session.account || docName && documentAccess && !role)
          ? <>{docName && <p role="alert">Bạn chưa có quyền truy cập tài liệu này hoặc không thể xác minh quyền truy cập.</p>}{!session.account && <AccountPanel />}</>
          : docName && !role ? <LoadingStatus>Đang kiểm tra quyền truy cập…</LoadingStatus>
          : docName
          ? <Suspense fallback={<LoadingStatus>Đang tải trình soạn thảo…</LoadingStatus>}>
              <Editor key={`${docName}:${session.account?.id ?? userId}:${role}`} userId={session.account?.id ?? userId} userName={session.account?.name ?? userName} editable={editable} includeLegacyDrafts={documentAccess?.access?.legacyDrafts === true} draftScope={session.enabled ? `${session.account?.id ?? userId}:${editable ? 'edit' : 'read'}` : undefined} docName={docName} docTitle={docTitle}
                initialTitle={initialTitle} onTitleChange={setDocTitle} onReloadGuardChange={setReloadGuard} appUpdate={appUpdate}
                floatingContent={assistant} />
            </Suspense>
          : <Welcome onOpen={switchDoc} />}
      </main>
      {!docName && assistant}
      {panel && <Dialog ref={dialogRef} labelledBy="access-dialog-label" backdropClassName="access-overlay" className="access-dialog" onBackdropClose={() => setPanel(null)}>
        <span id="access-dialog-label" className="visually-hidden">{panel === 'account' ? 'Tài khoản' : panel === 'share' ? 'Chia sẻ tài liệu' : 'Nhận xét'}</span>
        <Button ref={closeRef} className="access-close" onClick={() => setPanel(null)}>Đóng</Button>
        {panel === 'account' ? <AccountPanel onClose={() => setPanel(null)} beforeLogout={() => reloadGuard.current?.() ?? Promise.resolve()} /> : documentAccess?.access && (panel === 'share' ? <SharePanel key={docName} doc={docName} access={documentAccess.access} url={buildShareUrl()} /> : <CommentsPanel key={docName} doc={docName} access={documentAccess.access} />)}
      </Dialog>}
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      {/^\/admin\/?$/.test(window.location.pathname)
        ? <Suspense fallback={<LoadingStatus>Đang tải trang quản trị…</LoadingStatus>}><AdminPage /></Suspense>
        : <AccessProvider><Workspace /></AccessProvider>}
    </ThemeProvider>
  );
}
