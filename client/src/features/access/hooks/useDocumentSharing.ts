import { useEffect, useRef, useState } from 'react';
import type { DocumentAccess, SharedRole } from '../../../../../shared/access';
import { useAccessSession } from '../../../shared/access/session';
import { updateSharing, type SharingChange } from '../api/sharingApi';
import { errorMessage } from '../model/presentation';

export function useDocumentSharing(doc: string, access: DocumentAccess, url: string) {
  const { session } = useAccessSession();
  const [data, setData] = useState(access);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<SharedRole>('viewer');
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [invitation, setInvitation] = useState<{
    email: string;
    url: string;
    notification?: 'queued' | 'disabled';
  } | null>(null);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => setData(access), [access]);
  useEffect(() => {
    setInvitation(null);
    setError('');
    setNotice('');
    setEmail('');
    setBusy(false);
    return () => {
      pending.current?.abort();
      pending.current = null;
    };
  }, [doc, session.account?.id]);
  async function save(body: SharingChange) {
    if (pending.current) return false;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await updateSharing(doc, body, controller.signal);
      if (controller.signal.aborted) return false;
      setData(result);
      if (result.invitationToken && body.email) {
        const link = new URL(url);
        link.hash = new URLSearchParams({ invite: result.invitationToken }).toString();
        setInvitation({
          email: body.email,
          url: link.toString(),
          notification: result.invitationNotification,
        });
      } else {
        setInvitation(null);
        setNotice('Đã cập nhật quyền truy cập.');
      }
      window.dispatchEvent(new Event('syncwrite-access-changed'));
      return true;
    } catch (cause) {
      if (!controller.signal.aborted) setError(errorMessage(cause));
      return false;
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
      }
    }
  }
  return {
    data,
    email,
    setEmail,
    role,
    setRole,
    notify,
    setNotify,
    busy,
    error,
    notice,
    invitation,
    invite: async () => {
      const saved = await save({ email: email.trim().toLowerCase(), role, notify });
      if (saved) setEmail('');
      return saved;
    },
    changeMember: (email: string, role: SharedRole | null) => save({ email, role }),
    changeLinkRole: (linkRole: SharedRole | null) => save({ linkRole }),
  };
}
