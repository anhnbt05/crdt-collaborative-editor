import React, { useState } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCursor from '@tiptap/extension-collaboration-cursor';
import { useCollaboration } from '../hooks/useCollaboration';
import Toolbar from './Toolbar';
import HistoryPanel from './HistoryPanel';
import StatusBar from './StatusBar';
import CursorStyles from './CursorStyles';
import '../styles/editor.css';

interface EditorProps {
  userName: string;
  docName: string;
}

export default function Editor({ userName, docName }: EditorProps) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const {
    ydoc,
    provider,
    status,
    connectedUsers,
    isSynced,
    userColor,
    disconnect,
    reconnect,
  } = useCollaboration({ docName, userName });

  const editor = useEditor(
    {
      extensions: [
        StarterKit.configure({
          // Tiptap history disabled: Collaboration extension supplies Yjs-based undo/redo.
          history: false,
        }),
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
                provider: provider,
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
        },
      },
    },
    [ydoc, provider],
  );

  if (!ydoc || !provider) {
    return <div className="editor-loading">Đang khởi tạo...</div>;
  }

  return (
    <div className="editor-container">
      <CursorStyles users={connectedUsers} />
      <Toolbar
        editor={editor}
        historyOpen={historyOpen}
        onToggleHistory={() => setHistoryOpen(v => !v)}
      />
      {historyOpen && <HistoryPanel docName={docName} onRestored={() => setHistoryOpen(false)} />}
      <div className="editor-content-wrapper">
        <EditorContent editor={editor} />
      </div>
      <StatusBar
        status={status}
        connectedUsers={connectedUsers}
        isSynced={isSynced}
        userName={userName}
        onDisconnect={disconnect}
        onReconnect={reconnect}
      />
    </div>
  );
}

