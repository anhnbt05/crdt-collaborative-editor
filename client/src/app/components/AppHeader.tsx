import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Link2,
  LogOut,
  MessageSquareText,
  Pencil,
  UserRound,
} from 'lucide-react';
import ThemePicker from '../../shared/theme/ThemePicker';
import AppVersion from './AppVersion';
import type { useAppUpdate } from '../hooks/useAppUpdate';
import { useDismissiblePopover } from '../../shared/hooks/useDismissiblePopover';
import DocumentActions from '../../shared/components/DocumentActions';
import Button from '../../shared/ui/Button';

interface AppHeaderProps {
  authenticationPage?: boolean;
  showThemePicker?: boolean;
  userName: string;
  docName: string;
  docTitle: string;
  onRenameUser: (nextName: string) => void;
  onSwitchDoc: (nextDoc: string, title?: string, invitation?: string) => void;
  onGoHome: () => void;
  onCopyShareUrl: () => string;
  onAccount?: () => void;
  onLogout?: () => void;
  loggingOut?: boolean;
  onShare?: () => void;
  onComments?: () => void;
  appUpdate: ReturnType<typeof useAppUpdate>;
}

export default function AppHeader({
  authenticationPage = false,
  userName,
  docName,
  docTitle,
  onRenameUser,
  onSwitchDoc,
  onGoHome,
  onCopyShareUrl,
  appUpdate,
  onAccount,
  onLogout,
  loggingOut,
  onShare,
  onComments,
  showThemePicker = true,
}: AppHeaderProps) {
  const {
    open: editingDoc,
    setOpen: setEditingDoc,
    closePopover: closeDocEditor,
    containerRef: docContainerRef,
    popoverRef: docPopoverRef,
  } = useDismissiblePopover();

  const [editingUser, setEditingUser] = useState(false);
  const [draftUser, setDraftUser] = useState(userName);
  const userTriggerRef = useRef<HTMLButtonElement>(null);

  const [copied, setCopied] = useState(false);
  const {
    open: shareOpen,
    setOpen: setShareOpen,
    containerRef: shareRef,
    popoverRef: sharePopoverRef,
  } = useDismissiblePopover();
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
    if (!shareOpen) return;
    const input = sharePopoverRef.current?.querySelector('input');
    input?.focus({ preventScroll: true });
    input?.select();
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

  const headerClasses = ['app-header', editingUser ? 'is-editing-user' : '']
    .filter(Boolean)
    .join(' ');

  return (
    <header className={headerClasses}>
      <div className="header-left">
        <AppVersion update={appUpdate} />
        {!authenticationPage && (
          <div className="header-breadcrumb">
            <Button
              variant="unstyled"
              className="brand-title"
              onClick={onGoHome}
              aria-label="Trang bắt đầu SyncWrite"
            >
              SyncWrite
            </Button>
            {docName && <span className="header-divider">/</span>}
            {docName && (
              <div
                className="doc-switcher-wrapper"
                ref={docContainerRef}
                onBlur={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget)) setEditingDoc(false);
                }}
              >
                <Button
                  variant="unstyled"
                  className="doc-switcher-trigger"
                  onClick={openDocEditor}
                  title={docTitle}
                  aria-label={'Mở hoặc tạo tài liệu (hiện tại: ' + docTitle + ')'}
                  aria-expanded={editingDoc}
                  aria-controls="document-actions"
                >
                  <span>{docTitle}</span>
                  <ChevronDown size={13} aria-hidden="true" />
                </Button>
                {editingDoc && (
                  <div
                    id="document-actions"
                    className="release-popover document-popover"
                    ref={docPopoverRef}
                  >
                    <p className="document-current-title">{docTitle}</p>
                    <DocumentActions
                      docName={docName}
                      initialMode="open"
                      onOpen={(id, title, invitation) => {
                        onSwitchDoc(id, title, invitation);
                        closeDocEditor();
                      }}
                    />
                    <Button
                      variant="unstyled"
                      className="document-home-btn"
                      onClick={() => {
                        onGoHome();
                        closeDocEditor();
                      }}
                    >
                      Về trang bắt đầu
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="header-right">
        {onLogout && (
          <Button
            variant="header"
            onClick={onLogout}
            disabled={loggingOut}
            aria-label="Đăng xuất"
            title="Đăng xuất"
          >
            <LogOut size={15} aria-hidden="true" />
            <span className="header-action-label">Đăng xuất</span>
          </Button>
        )}
        {!authenticationPage &&
          !onLogout &&
          (editingUser ? (
            <form
              className="inline-edit-form"
              onSubmit={submitUser}
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) setEditingUser(false);
              }}
              onKeyDown={(event) => {
                if (event.key !== 'Escape') return;
                setEditingUser(false);
                window.requestAnimationFrame(() => userTriggerRef.current?.focus());
              }}
            >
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
              <Button
                variant="unstyled"
                type="submit"
                className="inline-edit-submit"
                onMouseDown={(e) => e.preventDefault()}
              >
                Lưu
              </Button>
            </form>
          ) : (
            <Button
              variant="unstyled"
              ref={userTriggerRef}
              className="user-pill"
              onClick={onAccount ?? openUserEditor}
              title={onAccount ? 'Quản lý tài khoản' : 'Nhấn để đổi tên hiển thị của bạn'}
              aria-label={
                onAccount ? 'Quản lý tài khoản' : `Đổi tên hiển thị (hiện tại: ${userName})`
              }
            >
              {onAccount ? (
                <UserRound size={15} aria-hidden="true" />
              ) : (
                <span className="user-pill-dot" />
              )}
              <span className="user-pill-name">{userName}</span>
              <span className="user-pill-compact" aria-hidden="true">
                {Array.from(userName.trim())[0]?.toUpperCase() || '?'}
              </span>
              {!onAccount && <Pencil size={11} className="user-pill-edit-icon" strokeWidth={2} />}
            </Button>
          ))}

        {docName && (
          <div className="share-link-wrapper" ref={shareRef}>
            <Button
              variant="header"
              className={copied ? 'is-active' : ''}
              onClick={onShare ?? handleCopy}
              title={onShare ? 'Chia sẻ tài liệu' : 'Sao chép liên kết cộng tác cho tài liệu này'}
              aria-label={
                onShare
                  ? 'Chia sẻ tài liệu'
                  : copied
                    ? 'Đã sao chép liên kết'
                    : 'Sao chép liên kết cộng tác'
              }
            >
              {copied ? <Check size={14} strokeWidth={2} /> : <Link2 size={14} strokeWidth={1.8} />}
              <span className="header-action-label">
                {onShare ? 'Chia sẻ' : copied ? 'Đã chép' : 'Sao chép liên kết cộng tác'}
              </span>
            </Button>
            <span className="visually-hidden" aria-live="polite">
              {copied ? 'Đã sao chép liên kết' : ''}
            </span>
            {shareOpen && (
              <div className="release-popover share-popover" ref={sharePopoverRef}>
                <p role="alert">
                  Không sao chép được. Bạn có thể chọn liên kết bên dưới để sao chép.
                </p>
                <input
                  className="share-link-input"
                  type="text"
                  readOnly
                  aria-label="Liên kết cộng tác"
                  value={onCopyShareUrl()}
                  onFocus={(event) => event.currentTarget.select()}
                />
              </div>
            )}
          </div>
        )}

        {onComments && (
          <Button variant="header" onClick={onComments} aria-label="Nhận xét">
            <MessageSquareText size={15} aria-hidden="true" />
            <span className="header-action-label">Nhận xét</span>
          </Button>
        )}
        {showThemePicker && <ThemePicker />}
      </div>
    </header>
  );
}
