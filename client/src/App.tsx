import React from 'react';
import { ThemeProvider } from './theme/ThemeContext';
import { useSessionParams } from './hooks/useSessionParams';
import AppHeader from './components/AppHeader';
import Editor from './components/Editor';

function Workspace() {
  const { userName, docName, renameUser, switchDoc, buildShareUrl } = useSessionParams();

  return (
    <div className="app-shell">
      <AppHeader
        userName={userName}
        docName={docName}
        onRenameUser={renameUser}
        onSwitchDoc={switchDoc}
        onCopyShareUrl={buildShareUrl}
      />
      <main className="app-main">
        <Editor key={docName} userName={userName} docName={docName} />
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
