import { useId } from 'react';
import { ChevronDown, LoaderCircle, LogOut } from 'lucide-react';
import type { Account } from '../../../../../shared/access';
import { useDismissiblePopover } from '../../../shared/hooks/useDismissiblePopover';
import Avatar from '../../../shared/ui/Avatar';
import Button from '../../../shared/ui/Button';
import '../account-menu.css';

interface AccountMenuProps {
  account: Account;
  onLogout: () => void;
  loggingOut?: boolean;
}

export default function AccountMenu({ account, onLogout, loggingOut = false }: AccountMenuProps) {
  const { open, setOpen, containerRef, popoverRef } = useDismissiblePopover();
  const panelId = useId();
  const email = account.email.endsWith('@accounts.syncwrite.invalid') ? null : account.email;

  return (
    <div
      className="account-menu"
      ref={containerRef}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <Button
        variant="unstyled"
        className="account-menu-trigger"
        aria-label={`Tài khoản của ${account.name}`}
        aria-expanded={open}
        aria-controls={panelId}
        title={account.name}
        onClick={() => setOpen((value) => !value)}
      >
        <Avatar name={account.name} small />
        <span className="account-menu-trigger-name">{account.name}</span>
        <ChevronDown className="account-menu-chevron" size={14} aria-hidden="true" />
      </Button>
      {open && (
        <div
          id={panelId}
          role="region"
          aria-label="Tài khoản"
          className="account-menu-panel"
          ref={popoverRef}
        >
          <div className="account-menu-identity">
            <Avatar name={account.name} />
            <div className="account-menu-details">
              <p className="account-menu-name">{account.name}</p>
              {(email || account.username) && (
                <p className="account-menu-email">{email ?? account.username}</p>
              )}
            </div>
          </div>
          <div className="account-menu-actions">
            <Button
              variant="danger"
              className="account-menu-logout"
              onClick={onLogout}
              disabled={loggingOut}
              aria-busy={loggingOut}
            >
              {loggingOut ? (
                <LoaderCircle size={16} className="account-menu-spinner" aria-hidden="true" />
              ) : (
                <LogOut size={16} aria-hidden="true" />
              )}
              {loggingOut ? 'Đang đăng xuất…' : 'Đăng xuất'}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
