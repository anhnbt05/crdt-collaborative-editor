import { useCallback, useEffect, useRef } from 'react';
import { ThemeProvider } from './theme/ThemeContext';
import { useSessionParams } from './hooks/useSessionParams';
import AppHeader from './components/AppHeader';
import Editor from './components/Editor';
import { useAppUpdate } from './hooks/useAppUpdate';
import Welcome from './components/Welcome';
import { getDocumentTitle } from './utils/documentName';
import DemoNotice from './components/DemoNotice';

function Workspace() {
  const { userId, userName, docName, renameUser, switchDoc, buildShareUrl } = useSessionParams();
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
  useEffect(() => {
    document.title = docName ? getDocumentTitle(docName) + ' · SyncWrite' : 'SyncWrite · Cùng viết, cùng hoàn thành';
    document.querySelector('meta[name="robots"]')?.setAttribute('content', docName ? 'noindex, nofollow' : 'index, follow');
  }, [docName]);

  return (
    <div className={docName ? 'app-shell' : 'app-shell is-home'}>
      <AppHeader
        userName={userName}
        docName={docName}
        onRenameUser={renameUser}
        onSwitchDoc={switchDoc}
        onGoHome={() => switchDoc('')}
        onCopyShareUrl={buildShareUrl}
        appUpdate={appUpdate}
      />
      <main className="app-main">
        <DemoNotice />
        {docName
          ? <Editor key={docName} userId={userId} userName={userName} docName={docName} onReloadGuardChange={setReloadGuard} appUpdate={appUpdate} />
          : <Welcome onOpen={switchDoc} />}
      </main>
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <Workspace />
    </ThemeProvider>
  );
}
