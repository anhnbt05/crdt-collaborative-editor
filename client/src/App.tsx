import { useCallback, useRef } from 'react';
import { ThemeProvider } from './theme/ThemeContext';
import { useSessionParams } from './hooks/useSessionParams';
import AppHeader from './components/AppHeader';
import Editor from './components/Editor';

function Workspace() {
  const { userId, userName, docName, renameUser, switchDoc, buildShareUrl } = useSessionParams();
  const reloadGuard = useRef<(() => Promise<void>) | null>(null);
  const setReloadGuard = useCallback((guard: (() => Promise<void>) | null) => { reloadGuard.current = guard; }, []);
  const beforeReload = useCallback(async () => {
    const guard = reloadGuard.current;
    if (!guard) throw new Error('Tài liệu chưa sẵn sàng để lưu.');
    await guard();
    if (reloadGuard.current !== guard) throw new Error('Tài liệu đã thay đổi. Hãy thử cập nhật lại.');
  }, []);

  return (
    <div className="app-shell">
      <AppHeader
        userName={userName}
        docName={docName}
        onRenameUser={renameUser}
        onSwitchDoc={switchDoc}
        onCopyShareUrl={buildShareUrl}
        onBeforeReload={beforeReload}
      />
      <main className="app-main">
        <Editor key={docName} userId={userId} userName={userName} docName={docName} onReloadGuardChange={setReloadGuard} />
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
