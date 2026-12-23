import Button from '../shared/ui/Button';
import { X } from 'lucide-react';
import Dialog from '../shared/ui/Dialog';
import { useDialogFocus } from '../shared/hooks/useDialogFocus';
import { AccessProvider } from '../features/access/components/AccessProvider';
import { AccountPanel } from '../features/access/components/AccountPanel';
import AuthPage from '../features/access/components/AuthPage';
import { useAuthAction } from '../features/access/hooks/useAuthAction';
import { SharePanel } from '../features/access/components/SharePanel';
import { CommentsPanel } from '../features/access/components/CommentsPanel';
import { useDocumentAccess } from '../features/access/hooks/useDocumentAccess';
import { useAccessSession } from '../shared/access/session';
import { canEdit } from '../../../shared/access';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { ThemeProvider } from '../shared/theme/ThemeContext';
import { useSessionParams } from './hooks/useSessionParams';
import AppHeader from './components/AppHeader';
import LoadingStatus from '../shared/components/LoadingStatus';
import { useAppUpdate } from './hooks/useAppUpdate';
import Welcome from '../features/home/components/Welcome';
import AssistantPanel from '../features/ai/components/AssistantPanel';
import MovablePortal from '../shared/ui/MovablePortal';
import DemoNotice from './components/DemoNotice';
import { usePageMetadata } from '../shared/hooks/usePageMetadata';
import { useSignOut } from '../features/access/hooks/useSignOut';
import FeedbackMessage from '../shared/ui/FeedbackMessage';

const Editor = lazy(() => import('../features/editor/components/Editor'));
const AdminRoute = lazy(() => import('../features/admin/components/AdminRoute'));
const WorkspaceHome = lazy(() => import('../features/workspace/components/WorkspaceHome'));
const aiEnabled =
  import.meta.env.VITE_AI_ENABLED === 'true' ||
  (import.meta.env.DEV && import.meta.env.VITE_AI_ENABLED !== 'false');

function Workspace() {
  const {
    userId,
    userName,
    docName,
    docTitle,
    initialTitle,
    setDocTitle,
    renameUser,
    switchDoc,
    buildShareUrl,
  } = useSessionParams();
  const { session } = useAccessSession();
  const documentAccess = useDocumentAccess(docName, session);
  const [panel, setPanel] = useState<'account' | 'share' | 'comments' | null>(null);
  const [assistantContainer, setAssistantContainer] = useState<HTMLElement | null>(null);
  const { dialogRef, closeRef } = useDialogFocus(() => setPanel(null), panel !== null);
  const role = documentAccess?.access?.role;
  const editable = role ? canEdit(role) : false;
  const reloadGuard = useRef<(() => Promise<void>) | null>(null);
  const setReloadGuard = useCallback((guard: (() => Promise<void>) | null) => {
    reloadGuard.current = guard;
  }, []);
  const beforeReload = useCallback(async () => {
    if (!docName) return;
    const guard = reloadGuard.current;
    if (!guard) throw new Error('Tài liệu chưa sẵn sàng để lưu.');
    await guard();
    if (reloadGuard.current !== guard)
      throw new Error('Tài liệu đã thay đổi. Hãy thử cập nhật lại.');
  }, [docName]);
  const appUpdate = useAppUpdate(beforeReload);
  const logout = useSignOut(async () => {
    await reloadGuard.current?.();
    setPanel(null);
  });
  const openingAdmin = session.account?.systemRole === 'admin' && !docName;
  useEffect(() => {
    if (openingAdmin) window.location.replace('/admin');
  }, [openingAdmin]);
  const visibleTitle = role ? docTitle : 'Tài liệu';
  usePageMetadata(docName, visibleTitle);
  const assistant = (aiEnabled || session.features?.ai) &&
    (!session.features?.managedAuth || (session.features.ai && session.account)) &&
    <MovablePortal container={assistantContainer}>
      <AssistantPanel key={session.account?.id ?? 'local'} owner={session.account?.id}
        documentId={docName || undefined} documentTitle={visibleTitle} onOpenDocument={switchDoc} />
    </MovablePortal>;
  const authAction = useAuthAction();
  const signingIn =
    session.enabled &&
    (!!authAction || (!session.account && (!docName || (!!documentAccess && !role))));

  if (openingAdmin) return <LoadingStatus>Đang mở trang quản trị…</LoadingStatus>;

  return (
    <div
      className={`${docName ? 'app-shell' : 'app-shell is-home'}${signingIn ? ' is-auth-page' : ''}`}
    >
      <AppHeader
        authenticationPage={signingIn}
        showThemePicker={!session.features?.workspace || signingIn}
        userName={session.account?.name ?? (session.enabled ? 'Đăng nhập' : userName)}
        account={session.account}
        docName={docName}
        docTitle={visibleTitle}
        onRenameUser={renameUser}
        onSwitchDoc={switchDoc}
        onGoHome={() => switchDoc('')}
        onCopyShareUrl={buildShareUrl}
        onAccount={session.enabled && !session.account ? () => setPanel('account') : undefined}
        onLogout={session.account && !signingIn ? logout.submit : undefined}
        loggingOut={logout.busy}
        onShare={session.enabled && role ? () => setPanel('share') : undefined}
        onComments={session.enabled && role ? () => setPanel('comments') : undefined}
        appUpdate={appUpdate}
      />
      <main className="app-main">
        {logout.error && <FeedbackMessage error>{logout.error}</FeedbackMessage>}
        {(!session.features?.managedAuth || session.features.publicDemo) && (
          <DemoNotice authenticated={session.enabled} />
        )}
        {session.enabled &&
        (authAction || (!docName && !session.account) || (docName && documentAccess && !role)) ? (
          !session.account || authAction ? (
            <AuthPage documentRestricted={!!docName && !authAction}>
              <AccountPanel />
            </AuthPage>
          ) : (
            <p className="access-denied-message" role="alert">
              Bạn chưa có quyền truy cập tài liệu này hoặc không thể xác minh quyền truy cập.
            </p>
          )
        ) : docName && !role ? (
          <LoadingStatus>Đang kiểm tra quyền truy cập…</LoadingStatus>
        ) : docName ? (
          <Suspense fallback={<LoadingStatus>Đang tải trình soạn thảo…</LoadingStatus>}>
            <Editor
              key={`${docName}:${session.account?.id ?? userId}:${role}`}
              userId={session.account?.id ?? userId}
              userName={session.account?.name ?? userName}
              editable={editable}
              includeLegacyDrafts={documentAccess?.access?.legacyDrafts === true}
              draftScope={
                session.enabled
                  ? `${session.account?.id ?? userId}:${editable ? 'edit' : 'read'}`
                  : undefined
              }
              docName={docName}
              docTitle={docTitle}
              initialTitle={initialTitle}
              onTitleChange={setDocTitle}
              onReloadGuardChange={setReloadGuard}
              appUpdate={appUpdate}
              floatingContent={<div ref={setAssistantContainer} style={{ display: 'contents' }} />}
            />
          </Suspense>
        ) : session.features?.workspace && session.account ? (
          <Suspense fallback={<LoadingStatus>Đang mở workspace…</LoadingStatus>}>
            <WorkspaceHome
              key={session.account.id}
              onOpen={switchDoc}
              onShare={(id, title) => {
                switchDoc(id, title);
                setPanel('share');
              }}
            />
          </Suspense>
        ) : (
          <Welcome onOpen={switchDoc} />
        )}
      </main>
      {assistant}
      {panel && (
        <Dialog
          ref={dialogRef}
          labelledBy="access-dialog-label"
          backdropClassName="access-overlay"
          className={`access-dialog${panel === 'comments' ? ' comments-dialog' : panel === 'share' ? ' share-dialog' : ''}`}
          onBackdropClose={() => setPanel(null)}
        >
          <span id="access-dialog-label" className="visually-hidden">
            {panel === 'account'
              ? 'Tài khoản'
              : panel === 'share'
                ? 'Chia sẻ tài liệu'
                : 'Nhận xét'}
          </span>
          <Button
            ref={closeRef}
            variant="ghost"
            iconOnly
            className="access-close"
            aria-label="Đóng"
            onClick={() => setPanel(null)}
          >
            <X size={19} aria-hidden="true" />
          </Button>
          {panel === 'account' ? (
            <AccountPanel onSignedIn={() => setPanel(null)} />
          ) : (
            documentAccess?.access &&
            (panel === 'share' ? (
              <SharePanel
                key={docName}
                doc={docName}
                access={documentAccess.access}
                url={buildShareUrl()}
                documentTitle={visibleTitle}
              />
            ) : (
              <CommentsPanel key={docName} doc={docName} access={documentAccess.access} />
            ))
          )}
        </Dialog>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AccessProvider>
        {/^\/admin\/?$/.test(window.location.pathname) ? (
          <Suspense fallback={<LoadingStatus>Đang tải trang quản trị…</LoadingStatus>}>
            <AdminRoute />
          </Suspense>
        ) : (
          <Workspace />
        )}
      </AccessProvider>
    </ThemeProvider>
  );
}
