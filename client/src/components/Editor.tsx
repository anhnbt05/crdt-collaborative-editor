import { useEffect, useState, type CSSProperties } from 'react';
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
import HistoryPanel from './HistoryPanel';
import StatusBar from './StatusBar';
import { downloadMarkdown } from '../utils/markdown';
import { FontSize } from '../extensions/fontSize';
import { useDocumentFont } from '../hooks/useDocumentFont';
import { getEditorFontDefinition } from '../document/fonts';

interface EditorProps {
  userId: string;
  userName: string;
  docName: string;
}

export default function Editor({ userId, userName, docName }: EditorProps) {
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const isBrowserOnline = useConnectionStatus();
  const {
    ydoc,
    provider,
    status,
    connectedUsers,
    isSynced,
    hasPendingLocalChanges,
    userColor,
    disconnect,
    reconnect,
  } = useCollaboration({ docName, userId, userName });
  const { fontId, setDocumentFont } = useDocumentFont(ydoc);

  const editor = useEditor(
    {
      extensions: [
        StarterKit.configure({
          // Tiptap history disabled: Collaboration extension supplies Yjs-based undo/redo.
          history: false,
        }),
        FontSize,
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

  const stats = useEditorStats(editor);
  const outline = useDocumentOutline(editor);

  if (!ydoc || !provider) {
    return <div className="editor-loading">Đang khởi tạo tài liệu...</div>;
  }

  return (
    <div className="editor-shell" style={{ '--editor-font': getEditorFontDefinition(fontId).stack } as CSSProperties}>
      <Toolbar
        editor={editor}
        fontId={fontId}
        onFontChange={setDocumentFont}
        outlineOpen={outlineOpen}
        onToggleOutline={() => setOutlineOpen((v) => !v)}
        historyOpen={historyOpen}
        onToggleHistory={() => setHistoryOpen((v) => !v)}
        onExportMarkdown={() => editor && downloadMarkdown(editor.getJSON(), docName)}
      />

      <div className="editor-workspace">
        {outlineOpen && (
          <OutlinePanel
            editor={editor}
            headings={outline.headings}
            activeId={outline.activeId}
            onClose={() => setOutlineOpen(false)}
          />
        )}

        <div className="editor-viewport">
          <article className="editor-paper">
            <div className="editor-content-wrapper">
              <EditorContent editor={editor} />
            </div>
          </article>
        </div>

        {historyOpen && (
          <HistoryPanel
            docName={docName}
            userId={userId}
            ydoc={ydoc}
            onClose={() => setHistoryOpen(false)}
          />
        )}
      </div>

      <StatusBar
        status={status}
        connectedUsers={connectedUsers}
        isSynced={isSynced}
        hasPendingLocalChanges={hasPendingLocalChanges}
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
