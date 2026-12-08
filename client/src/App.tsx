import { useCallback, useEffect, useRef, useState } from 'react';
import { ThemeProvider } from './theme/ThemeContext';
import { useSessionParams } from './hooks/useSessionParams';
import AppHeader from './components/AppHeader';
import Editor from './components/Editor';
import { useAppUpdate } from './hooks/useAppUpdate';
import Welcome from './components/Welcome';
import { getDocumentTitle } from './utils/documentName';
import { identityKey, useAuth } from './hooks/useAuth';

function Workspace() {
  const { userId: localUserId, userName: localUserName, docName, renameUser, switchDoc, buildShareUrl } = useSessionParams();
  const auth = useAuth(docName);
  const userId = auth.identity ? identityKey(auth.identity) : localUserId;
  const userName = localUserName;
  const [logoutError, setLogoutError] = useState<string | null>(null);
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
  const logout = async () => {
    try {
      setLogoutError(null);
      if (reloadGuard.current) await reloadGuard.current();
      await auth.logout();
    } catch (cause) { setLogoutError(cause instanceof Error ? cause.message : 'Không đăng xuất được.'); }
  };
  const createDocument = useCallback(async (name: string) => {
    if (auth.enabled) {
      const response = await fetch('/api/documents', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ docName: name }) });
      if (!response.ok) {
        const body = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(body.error === 'authentication-required' ? 'Bạn cần đăng nhập để tạo tài liệu.' : 'Không tạo được tài liệu.');
      }
    }
    switchDoc(name);
  }, [auth.enabled, switchDoc]);
  useEffect(() => {
    document.title = docName ? getDocumentTitle(docName) + ' · SyncWrite' : 'SyncWrite · Cùng viết, cùng hoàn thành';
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
        authEnabled={auth.enabled}
        authenticated={auth.authenticated}
        onLogin={auth.login}
        onLogout={logout}
        role={auth.role}
        onAccessChange={auth.refresh}
      />
      <main className="app-main">
        {logoutError && <p role="alert">{logoutError}</p>}
        {auth.loading ? <p role="status">Đang kiểm tra phiên đăng nhập…</p>
          : auth.error ? <p role="alert">{auth.error}</p>
          : auth.enabled && !auth.authenticated
          ? <section className="welcome-actions auth-gate" aria-labelledby="auth-gate-title"><h1 id="auth-gate-title">Đăng nhập để tiếp tục</h1><p>Tài liệu cộng tác chỉ dành cho danh tính đã xác thực.</p><button type="button" className="release-update-btn" onClick={auth.login}>Đăng nhập</button></section>
          : auth.enabled && docName && !auth.role
          ? <section className="welcome-actions auth-gate"><h1>Bạn chưa có quyền truy cập tài liệu</h1><p>Hãy nhờ chủ tài liệu cấp quyền cho tài khoản đang đăng nhập. Bản nháp riêng vẫn được giữ trên thiết bị.</p></section>
          : docName
          ? <Editor key={`${userId}\u0000${docName}`} userId={userId} userName={userName} docName={docName} authenticated={auth.authenticated} readOnly={auth.role === 'viewer'} canManage={!auth.enabled || auth.role === 'owner'} onReloadGuardChange={setReloadGuard} appUpdate={appUpdate} />
          : <Welcome onOpen={switchDoc} onCreate={createDocument} />}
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
