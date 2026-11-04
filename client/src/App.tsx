import React, { useState } from 'react';
import Editor from './components/Editor';
import './App.css';

function App() {
  const [userName] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('user') || `User-${Math.random().toString(36).substring(2, 6)}`;
  });

  const [docName] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('doc') || 'default-doc';
  });

  return (
    <div className="app">
      <header className="app-header">
        <h1>📝 CRDT Collaborative Editor</h1>
        <div className="header-info">
          <span className="user-badge">👤 {userName}</span>
          <span className="doc-badge">📄 {docName}</span>
        </div>
      </header>
      <main className="app-main">
        <Editor userName={userName} docName={docName} />
      </main>
    </div>
  );
}

export default App;
