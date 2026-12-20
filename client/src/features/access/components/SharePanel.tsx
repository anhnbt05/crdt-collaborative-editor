import { useEffect, useState } from 'react';
import type { DocumentAccess, SharedRole } from '../../../../../shared/access';
import { accessRequest } from '../../../shared/access/session';
import Button from '../../../shared/ui/Button';
import { roles, labels, docPath, errorMessage } from '../model/presentation';

export function SharePanel({ doc, access, url }: { doc: string; access: DocumentAccess; url: string }) {
  const [data, setData] = useState(access);
  const [invitation, setInvitation] = useState<{ email: string; url: string } | null>(null);
  useEffect(() => {
    setData(access);
  }, [access]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<SharedRole>('viewer');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (body: { email?: string; role?: SharedRole | null; linkRole?: SharedRole | null }) => {
    setBusy(true);
    setError('');
    try {
      const result = await accessRequest<DocumentAccess>(docPath(doc, 'access'), body);
      setData(result);
      if (result.invitationToken && body.email) {
        const link = new URL(url);
        link.hash = new URLSearchParams({ invite: result.invitationToken }).toString();
        setInvitation({ email: body.email, url: link.toString() });
      } else setInvitation(null);
      window.dispatchEvent(new Event('syncwrite-access-changed'));
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="access-card share-card">
      <h2>Chia sẻ tài liệu</h2>
      <p>Quyền của bạn · {labels[data.role]}</p>
      {data.role === 'owner' && (
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void save({ email, role });
            }}
          >
            <label>
              Thêm người qua email
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <select
              aria-label="Quyền collaborator"
              value={role}
              onChange={(e) => setRole(e.target.value as SharedRole)}
            >
              {roles.map((r) => (
                <option key={r} value={r}>
                  {labels[r]}
                </option>
              ))}
            </select>
            <Button type="submit" disabled={busy}>
              Chia sẻ
            </Button>
          </form>
          {invitation && (
            <div className="invitation-result">
              <p>Lời mời được tạo. Gửi liên kết riêng này đến {invitation.email} để người nhận xác nhận quyền.</p>
              <label>
                Liên kết lời mời
                <input readOnly value={invitation.url} onFocus={(e) => e.target.select()} />
              </label>
              <a
                href={`mailto:${encodeURIComponent(invitation.email)}?subject=${encodeURIComponent('Lời mời cộng tác SyncWrite')}&body=${encodeURIComponent(invitation.url)}`}
              >
                Mở email để gửi lời mời
              </a>
              <Button
                onClick={() =>
                  void navigator.clipboard
                    .writeText(invitation.url)
                    .catch(() => setError('Hãy sao chép liên kết trong ô phía trên.'))
                }
              >
                Sao chép lời mời
              </Button>
            </div>
          )}
          <h3>Người có quyền truy cập</h3>
          <p>
            {data.owner?.name} · {data.owner?.email} · Chủ sở hữu
          </p>
          {data.collaborators?.map((c) => (
            <div className="collaborator-row" key={c.account.id}>
              <span>
                {c.account.name}
                <small>{c.account.email}</small>
              </span>
              <select
                disabled={busy}
                aria-label={`Quyền của ${c.account.email}`}
                value={c.role}
                onChange={(e) =>
                  void save({ email: c.account.email, role: (e.target.value || null) as SharedRole | null })
                }
              >
                {roles.map((r) => (
                  <option key={r} value={r}>
                    {labels[r]}
                  </option>
                ))}
                <option value="">Xóa quyền</option>
              </select>
            </div>
          ))}
          {data.invitations?.map((i) => (
            <div key={i.email} className="collaborator-row">
              <span>
                {i.email}
                <small>Đang chờ xác nhận · {labels[i.role]}</small>
              </span>
              <Button disabled={busy} onClick={() => void save({ email: i.email, role: null })}>
                Hủy lời mời
              </Button>
            </div>
          ))}
          <h3>Quyền truy cập chung</h3>
          <select
            disabled={busy}
            aria-label="Quyền truy cập chung"
            value={data.linkRole ?? ''}
            onChange={(e) => void save({ linkRole: (e.target.value || null) as SharedRole | null })}
          >
            <option value="">Restricted · Chỉ người được cấp quyền</option>
            {roles.map((r) => (
              <option key={r} value={r}>
                Anyone with the link · {labels[r]}
              </option>
            ))}
          </select>
        </>
      )}
      <label>
        Liên kết
        <input readOnly value={url} onFocus={(e) => e.target.select()} />
      </label>
      <Button
        onClick={() =>
          void navigator.clipboard.writeText(url).catch(() => setError('Hãy sao chép liên kết trong ô phía trên.'))
        }
      >
        Sao chép liên kết
      </Button>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
