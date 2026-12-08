import { useEffect, useState, type FormEvent } from 'react';
import type { DocumentRole } from '../hooks/useAuth';
import { useDismissiblePopover } from '../hooks/useDismissiblePopover';

interface Member {
  issuer: string;
  subject: string;
  email?: string;
  displayName?: string;
  role: DocumentRole;
}

interface AccessPanelProps {
  docName: string;
  role: DocumentRole | null;
  onAccessChange: () => Promise<void>;
}

export default function AccessPanel({ docName, role, onAccessChange }: AccessPanelProps) {
  const { open, setOpen, containerRef, popoverRef } = useDismissiblePopover();
  const [members, setMembers] = useState<Member[]>([]);
  const [invitations, setInvitations] = useState<Array<{ email: string; role: string }>>([]);
  const [email, setEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'editor' | 'viewer'>('editor');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setOpen(false);
    setMembers([]);
    setInvitations([]);
    setError(null);
  }, [docName, setOpen]);

  if (role !== 'owner') return null;

  const load = async () => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/access?doc=${encodeURIComponent(docName)}`, { credentials: 'include' });
      if (!response.ok) throw new Error('Không tải được danh sách quyền.');
      const body = await response.json() as { members: Member[]; invitations: Array<{ email: string; role: string }> };
      setMembers(body.members);
      setInvitations(body.invitations);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không tải được danh sách quyền.');
    } finally {
      setBusy(false);
    }
  };

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next) void load();
  };

  const invite = async (event: FormEvent) => {
    event.preventDefault();
    if (!email.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/access', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ docName, email: email.trim(), role: inviteRole }),
      });
      if (!response.ok) throw new Error('Không tạo được lời mời.');
      setEmail('');
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không tạo được lời mời.');
    } finally {
      setBusy(false);
    }
  };

  const changeRole = async (member: Member, nextRole: DocumentRole) => {
    if (nextRole === 'owner' && !window.confirm('Chuyển quyền sở hữu và rời tài liệu này?')) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/access', {
        method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ docName, issuer: member.issuer, subject: member.subject, email: member.email, displayName: member.displayName, role: nextRole }),
      });
      if (!response.ok) throw new Error('Không đổi được quyền.');
      if (nextRole === 'owner') { await onAccessChange(); return; }
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không đổi được quyền.');
    } finally {
      setBusy(false);
    }
  };

  const revokeInvitation = async (email: string) => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/access', {
        method: 'DELETE', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ docName, email }),
      });
      if (!response.ok) throw new Error('Không thu hồi được lời mời.');
      await load();
    } catch { setError('Không thu hồi được lời mời.'); }
    finally { setBusy(false); }
  };

  const revoke = async (member: Member) => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/access', {
        method: 'DELETE', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ docName, issuer: member.issuer, subject: member.subject }),
      });
      if (!response.ok) throw new Error('Không thu hồi được quyền.');
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thu hồi được quyền.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="share-link-wrapper" ref={containerRef}>
      <button type="button" className="header-action-btn" onClick={toggle} aria-expanded={open} aria-label="Quản lý quyền tài liệu">
        Quyền truy cập
      </button>
      {open && <div className="release-popover share-popover access-popover" ref={popoverRef}>
        <strong>Quyền tài liệu</strong>
        <ul className="access-member-list">
          {members.map((member) => <li key={`${member.issuer}\u0000${member.subject}`}>
            <span>{member.displayName || member.email || member.subject}</span>
            <select value={member.role} disabled={busy || member.role === 'owner'} onChange={(event) => void changeRole(member, event.target.value as DocumentRole)} aria-label={`Vai trò của ${member.displayName || member.subject}`}>
              <option value="owner">Owner</option>
              <option value="editor">Editor</option>
              <option value="viewer">Viewer</option>
            </select>
            {member.role !== 'owner' && <button type="button" onClick={() => void revoke(member)} disabled={busy}>Thu hồi</button>}
          </li>)}
        </ul>
        {invitations.length > 0 && <><strong>Lời mời đang chờ</strong><ul className="access-member-list">{invitations.map((invitation) => <li key={invitation.email}><span>{invitation.email} · {invitation.role}</span><button type="button" disabled={busy} onClick={() => void revokeInvitation(invitation.email)}>Thu hồi lời mời</button></li>)}</ul></>}
        <form onSubmit={(event) => void invite(event)}>
          <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="Email đã xác minh" aria-label="Email được cấp quyền" />
          <select value={inviteRole} onChange={(event) => setInviteRole(event.target.value as 'editor' | 'viewer')} aria-label="Vai trò lời mời">
            <option value="editor">Editor</option>
            <option value="viewer">Viewer</option>
          </select>
          <button type="submit" disabled={busy || !email.trim()}>Mời</button>
        </form>
        {error && <p role="alert">{error}</p>}
      </div>}
    </div>
  );
}
