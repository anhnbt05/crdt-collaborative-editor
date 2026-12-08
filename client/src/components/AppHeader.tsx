import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Link2, Pencil } from 'lucide-react';
import ThemePicker from './ThemePicker';
import AppVersion from './AppVersion';
import type { useAppUpdate } from '../hooks/useAppUpdate';
import { useDismissiblePopover } from '../hooks/useDismissiblePopover';
import DocumentActions from './DocumentActions';
import { getDocumentTitle } from '../utils/documentName';
import AccessPanel from './AccessPanel';
import type { DocumentRole } from '../hooks/useAuth';

interface AppHeaderProps {
  userName: string;
  docName: string;
  onRenameUser: (nextName: string) => void;
  onSwitchDoc: (nextDoc: string) => void;
  onGoHome: () => void;
  onCopyShareUrl: () => string;
  appUpdate: ReturnType<typeof useAppUpdate>;
  authEnabled: boolean;
  authenticated: boolean;
  onLogin: () => void;
  onLogout: () => Promise<void>;
  role: DocumentRole | null;
  onAccessChange: () => Promise<void>;
}

export default function AppHeader({
  userName,
  docName,
  onRenameUser,
  onSwitchDoc,
  onGoHome,
  onCopyShareUrl,
  appUpdate,
  authEnabled,
  authenticated,
  onLogin,
  onLogout,
  role,
  onAccessChange,
}: AppHeaderProps) {
  const { open: editingDoc, setOpen: setEditingDoc, closePopover: closeDocEditor, containerRef: docContainerRef, popoverRef: docPopoverRef } = useDismissiblePopover();
  const docTitle = getDocumentTitle(docName);

  const [editingUser, setEditingUser] = useState(false);
  const [draftUser, setDraftUser] = useState(userName);
  const userTriggerRef = useRef<HTMLButtonElement>(null);

  const [copied, setCopied] = useState(false);
  const { open: shareOpen, setOpen: setShareOpen, containerRef: shareRef, popoverRef: sharePopoverRef } = useDismissiblePopover();
  const copyTimer = useRef<number>();
  const copyRequest = useRef(0);
  useEffect(() => {
    setCopied(false);
    setShareOpen(false);
    setEditingDoc(false);
    return () => {
      copyRequest.current++;
      window.clearTimeout(copyTimer.current);
    };
  }, [docName, setShareOpen, setEditingDoc]);
  useEffect(() => {
    if (shareOpen) sharePopoverRef.current?.querySelector('input')?.focus({ preventScroll: true });
  }, [shareOpen, sharePopoverRef]);

  useEffect(() => {
    if (editingDoc) docPopoverRef.current?.querySelector('input')?.focus({ preventScroll: true });
  }, [editingDoc, docPopoverRef]);

  const openDocEditor = () => {
    setEditingDoc((open) => !open);
  };

  const openUserEditor = () => {
    setDraftUser(userName);
    setEditingUser(true);
  };

  const submitUser = (e: React.FormEvent) => {
    e.preventDefault();
    if (draftUser.trim()) {
      onRenameUser(draftUser.trim());
    }
    setEditingUser(false);
  };

  const handleCopy = async () => {
    const request = ++copyRequest.current;
    window.clearTimeout(copyTimer.current);
    setCopied(false);
    const url = onCopyShareUrl();
    try {
      await navigator.clipboard.writeText(url);
      if (request !== copyRequest.current) return;
      setCopied(true);
      setShareOpen(false);
      copyTimer.current = window.setTimeout(() => setCopied(false), 1800);
    } catch {
      if (request === copyRequest.current) setShareOpen(true);
    }
  };

  const headerClasses = [
    'app-header',
    editingUser ? 'is-editing-user' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <header className={headerClasses}>
      <div className="header-left">
        <AppVersion update={appUpdate} />
        <div className="header-breadcrumb">
          <button type="button" className="brand-title" onClick={onGoHome} aria-label="Trang bắt đầu SyncWrite">SyncWrite</button>
          {docName && <span className="header-divider">/</span>}
          {docName && <div className="doc-switcher-wrapper" ref={docContainerRef}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) setEditingDoc(false);
            }}>
            <button type="button" className="doc-switcher-trigger" onClick={openDocEditor}
              title={docTitle} aria-label={'Mở hoặc tạo tài liệu (hiện tại: ' + docTitle + ')' }
              aria-expanded={editingDoc} aria-controls="document-actions">
              <span>{docTitle}</span>
              <ChevronDown size={13} aria-hidden="true" />
            </button>
            {editingDoc && (
              <div id="document-actions" className="release-popover document-popover" ref={docPopoverRef}>
                <p className="document-current-title">{docTitle}</p>
                <DocumentActions docName={docName} initialMode="open" onOpen={(name) => {
                  onSwitchDoc(name);
                  closeDocEditor();
                }} />
                <button type="button" className="document-home-btn" onClick={() => {
                  onGoHome();
                  closeDocEditor();
                }}>Về trang bắt đầu</button>
              </div>
            )}
          </div>}
        </div>
      </div>

      <div className="header-right">
        {authEnabled && !authenticated ? (
          <button type="button" className="user-pill" onClick={onLogin}>Đăng nhập</button>
        ) : editingUser ? (
          <form className="inline-edit-form" onSubmit={submitUser}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) setEditingUser(false);
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Escape') return;
              setEditingUser(false);
              window.requestAnimationFrame(() => userTriggerRef.current?.focus());
            }}>
            <input
              type="text"
              className="inline-edit-input"
              value={draftUser}
              onChange={(e) => setDraftUser(e.target.value)}
              name="name"
              autoComplete="nickname"
              spellCheck={false}
              maxLength={32}
              autoFocus
              aria-label="Tên hiển thị của bạn"
            />
            <button
              type="submit"
              className="inline-edit-submit"
              onMouseDown={(e) => e.preventDefault()}
            >
              Lưu
            </button>
          </form>
        ) : (
          <button
            ref={userTriggerRef}
            type="button"
            className="user-pill"
            onClick={openUserEditor}
            title="Nhấn để đổi tên hiển thị của bạn"
            aria-label={`Đổi tên hiển thị (hiện tại: ${userName})`}
          >
            <span className="user-pill-dot" />
            <span className="user-pill-name">{userName}</span>
            <Pencil size={11} className="user-pill-edit-icon" strokeWidth={2} />
          </button>
        )}

        {authEnabled && authenticated && <button type="button" className="release-copy-btn" onClick={() => void onLogout()}>Đăng xuất</button>}

        {docName && <div className="share-link-wrapper" ref={shareRef}>
          <button
            type="button"
            className={`header-action-btn ${copied ? 'is-active' : ''}`}
            onClick={handleCopy}
            title="Sao chép liên kết cộng tác cho tài liệu này"
            aria-label={copied ? 'Đã sao chép liên kết' : 'Sao chép liên kết cộng tác'}
          >
            {copied ? <Check size={14} strokeWidth={2} /> : <Link2 size={14} strokeWidth={1.8} />}
            <span className="header-action-label">{copied ? 'Đã chép' : 'Sao chép liên kết cộng tác'}</span>
          </button>
          <span className="visually-hidden" aria-live="polite">{copied ? 'Đã sao chép liên kết' : ''}</span>
          {shareOpen && (
            <div className="release-popover share-popover" ref={sharePopoverRef}>
              <p role="alert">Không sao chép được. Bạn có thể chọn liên kết bên dưới để sao chép.</p>
              <input className="share-link-input" type="text" readOnly
                aria-label="Liên kết cộng tác" value={onCopyShareUrl()}
                onFocus={(event) => event.currentTarget.select()} />
            </div>
          )}
        </div>}

        {docName && authEnabled && authenticated && <AccessPanel docName={docName} role={role} onAccessChange={onAccessChange} />}

        <ThemePicker />
      </div>
    </header>
  );
}
