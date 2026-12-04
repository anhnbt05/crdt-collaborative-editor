import { useEffect, type CSSProperties } from 'react';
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
import { useEditorDrawers } from '../hooks/useEditorDrawers';
import { getEditorFontDefinition } from '../document/fonts';

interface EditorProps {
  userId: string;
  userName: string;
  docName: string;
  onReloadGuardChange: (guard: (() => Promise<void>) | null) => void;
}

export default function Editor({ userId, userName, docName, onReloadGuardChange }: EditorProps) {
  const { outlineOpen, historyOpen, isCompact, toggleDrawer, closeDrawer, closeDrawers } = useEditorDrawers();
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
    prepareForReload,
  } = useCollaboration({ docName, userId, userName });
  const { fontId, setDocumentFont } = useDocumentFont(ydoc);

  useEffect(() => {
    onReloadGuardChange(prepareForReload);
    return () => onReloadGuardChange(null);
  }, [onReloadGuardChange, prepareForReload]);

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
          role: 'textbox',
          'aria-label': 'Nội dung tài liệu',
          'aria-multiline': 'true',
          'aria-placeholder': 'Bắt đầu viết nội dung của bạn…',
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
    return <div className="editor-loading" role="status">Đang khởi tạo tài liệu…</div>;
  }

  return (
    <div className="editor-shell" style={{ '--editor-font': getEditorFontDefinition(fontId).stack } as CSSProperties}>
      <Toolbar
        editor={editor}
        fontId={fontId}
        onFontChange={setDocumentFont}
        outlineOpen={outlineOpen}
        onToggleOutline={() => toggleDrawer('outline')}
        historyOpen={historyOpen}
        onToggleHistory={() => toggleDrawer('history')}
        onExportMarkdown={() => editor && downloadMarkdown(editor.getJSON(), docName)}
      />

      <div className="editor-workspace">
        {isCompact && (outlineOpen || historyOpen) && (
          <div className="drawer-backdrop" onClick={closeDrawers} aria-hidden="true" />
        )}

        {outlineOpen && (
          <OutlinePanel
            editor={editor}
            headings={outline.headings}
            activeId={outline.activeId}
            onClose={() => closeDrawer('outline')}
            onNavigate={isCompact ? () => closeDrawer('outline') : undefined}
          />
        )}

        <div className="editor-viewport">
          <article className="editor-paper">
            <div className="editor-content-wrapper">
              <EditorContent editor={editor} />
              {editor?.isEmpty && (
                <div className="editor-empty-hint" aria-hidden="true">
                  <p>Bắt đầu viết nội dung của bạn…</p>
                  <span>Dùng H1 hoặc H2 để tạo mục lục cho tài liệu.</span>
                </div>
              )}
            </div>
          </article>
        </div>

        {historyOpen && (
          <HistoryPanel
            docName={docName}
            userId={userId}
            ydoc={ydoc}
            onClose={() => closeDrawer('history')}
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
