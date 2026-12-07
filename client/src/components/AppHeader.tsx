import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Link2, Pencil } from 'lucide-react';
import ThemePicker from './ThemePicker';
import AppVersion from './AppVersion';
import type { useAppUpdate } from '../hooks/useAppUpdate';
import { useDismissiblePopover } from '../hooks/useDismissiblePopover';

interface AppHeaderProps {
  userName: string;
  docName: string;
  onRenameUser: (nextName: string) => void;
  onSwitchDoc: (nextDoc: string) => void;
  onCopyShareUrl: () => string;
  appUpdate: ReturnType<typeof useAppUpdate>;
}

export default function AppHeader({
  userName,
  docName,
  onRenameUser,
  onSwitchDoc,
  onCopyShareUrl,
  appUpdate,
}: AppHeaderProps) {
  const { open: editingDoc, setOpen: setEditingDoc, closePopover: closeDocEditor, containerRef: docContainerRef, popoverRef: docPopoverRef } = useDismissiblePopover();
  const [draftDoc, setDraftDoc] = useState(docName);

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
    return () => {
      copyRequest.current++;
      window.clearTimeout(copyTimer.current);
    };
  }, [docName, setShareOpen]);
  useEffect(() => {
    if (shareOpen) sharePopoverRef.current?.querySelector('input')?.focus({ preventScroll: true });
  }, [shareOpen, sharePopoverRef]);

  useEffect(() => {
    if (editingDoc) docPopoverRef.current?.querySelector('input')?.focus({ preventScroll: true });
  }, [editingDoc, docPopoverRef]);

  const openDocEditor = () => {
    setDraftDoc(docName);
    setEditingDoc((open) => !open);
  };

  const submitDoc = (e: React.FormEvent) => {
    e.preventDefault();
    if (draftDoc.trim()) {
      onSwitchDoc(draftDoc.trim());
    }
    closeDocEditor();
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
          <span className="brand-title">SyncWrite</span>
          <span className="header-divider">/</span>
          <div className="doc-switcher-wrapper" ref={docContainerRef}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) setEditingDoc(false);
            }}>
            <button type="button" className="doc-switcher-trigger" onClick={openDocEditor}
              title="Mở tài liệu hoặc tạo tài liệu mới" aria-label={`Mở hoặc tạo tài liệu (hiện tại: ${docName})`}
              aria-expanded={editingDoc} aria-controls="document-actions">
              <span>{docName}</span>
              <ChevronDown size={13} aria-hidden="true" />
            </button>
            {editingDoc && (
              <div id="document-actions" className="release-popover document-popover" ref={docPopoverRef}>
                <form className="inline-edit-form" onSubmit={submitDoc}>
                  <label htmlFor="document-name">Mở tài liệu</label>
                  <input id="document-name" type="text" className="inline-edit-input mono"
                    value={draftDoc} onChange={(event) => setDraftDoc(event.target.value)} name="document"
                    autoComplete="off" spellCheck={false} aria-label="Tên tài liệu" aria-describedby="document-open-help" />
                  <p id="document-open-help">Nhập tên tài liệu cần mở. Tên chưa tồn tại sẽ mở một tài liệu trống.</p>
                  <button type="submit" className="inline-edit-submit" disabled={!draftDoc.trim()}>Mở tài liệu</button>
                </form>
                <button type="button" className="release-copy-btn document-create-btn" onClick={() => {
                  onSwitchDoc(`tai-lieu-${crypto.randomUUID()}`);
                  closeDocEditor();
                }}>Tạo tài liệu mới</button>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="header-right">
        {editingUser ? (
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

        <div className="share-link-wrapper" ref={shareRef}>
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
        </div>

        <ThemePicker />
      </div>
    </header>
  );
}
