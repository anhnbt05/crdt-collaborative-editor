import { lazy, Suspense, useCallback, useRef } from 'react';
import { ThemeProvider } from './theme/ThemeContext';
import { useSessionParams } from './hooks/useSessionParams';
import AppHeader from './components/AppHeader';
import LoadingStatus from './components/LoadingStatus';
import { useAppUpdate } from './hooks/useAppUpdate';
import Welcome from './components/Welcome';
import DemoNotice from './components/DemoNotice';
import { usePageMetadata } from './hooks/usePageMetadata';

const Editor = lazy(() => import('./components/Editor'));
const AdminPage = lazy(() => import('./components/admin/AdminPage'));

function Workspace() {
  const { userId, userName, docName, docTitle, initialTitle, setDocTitle, renameUser, switchDoc, buildShareUrl } = useSessionParams();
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
  usePageMetadata(docName, docTitle);

  return (
    <div className={docName ? 'app-shell' : 'app-shell is-home'}>
      <AppHeader
        userName={userName}
        docName={docName}
        docTitle={docTitle}
        onRenameUser={renameUser}
        onSwitchDoc={switchDoc}
        onGoHome={() => switchDoc('')}
        onCopyShareUrl={buildShareUrl}
        appUpdate={appUpdate}
      />
      <main className="app-main">
        <DemoNotice />
        {docName
          ? <Suspense fallback={<LoadingStatus>Đang tải trình soạn thảo…</LoadingStatus>}>
              <Editor key={docName} userId={userId} userName={userName} docName={docName} docTitle={docTitle}
                initialTitle={initialTitle} onTitleChange={setDocTitle} onReloadGuardChange={setReloadGuard} appUpdate={appUpdate} />
            </Suspense>
          : <Welcome onOpen={switchDoc} />}
      </main>
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      {/^\/admin\/?$/.test(window.location.pathname)
        ? <Suspense fallback={<LoadingStatus>Đang tải trang quản trị…</LoadingStatus>}><AdminPage /></Suspense>
        : <Workspace />}
    </ThemeProvider>
  );
}
