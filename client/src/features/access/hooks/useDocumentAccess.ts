import { useEffect, useState } from 'react';
import type { DocumentAccess } from '../../../../../shared/access';
import { accessRequest, AccessError, type Session } from '../../../shared/access/session';
import { readCached, cache } from '../infrastructure/sessionCache';
import { docPath } from '../model/presentation';

export function useDocumentAccess(doc: string, session: Session) {
  const [result, setResult] = useState<{
    doc: string;
    user: string;
    access: DocumentAccess | null;
    error?: string;
  } | null>(null);
  const user = session.account?.id ?? '';
  useEffect(() => {
    if (!doc || !session.enabled) return;
    let live = true;
    let pending = false;
    const key = `syncwrite:access:${user}:${doc}`;
    const refresh = async () => {
      if (pending) return;
      pending = true;
      try {
        const invitation = new URLSearchParams(window.location.hash.slice(1)).get('invite');
        if (invitation && user) {
          try {
            await accessRequest(docPath(doc, 'accept'), { invitation });
          } catch (error) {
            // A stale/wrong invitation must not hide an existing owner or collaborator grant.
            // Only a successful independent access lookup permits the document to open.
            await accessRequest<DocumentAccess>(docPath(doc, 'access'));
            if (!(error instanceof AccessError)) throw error;
          }
          if (!live) return;
          const url = new URL(window.location.href);
          if (
            url.searchParams.get('doc') === doc &&
            new URLSearchParams(url.hash.slice(1)).get('invite') === invitation
          ) {
            url.hash = '';
            window.history.replaceState({}, '', url);
          }
        }
        const access = await accessRequest<DocumentAccess>(docPath(doc, 'access'));
        if (live) {
          cache(key, { role: access.role, ...(access.legacyDrafts ? { legacyDrafts: true } : {}) });
          setResult({ doc, user, access });
        }
      } catch (error) {
        if (!live) return;
        if (error instanceof AccessError) {
          cache(key, null);
          setResult({ doc, user, access: null, error: error.message });
        } else {
          const cached = readCached<DocumentAccess>(key);
          if (cached)
            setResult((current) =>
              current?.doc === doc && current.user === user
                ? current
                : { doc, user, access: cached },
            );
          else setResult({ doc, user, access: null, error: 'offline-access-unavailable' });
        }
      } finally {
        pending = false;
      }
    };
    void refresh();
    const timer = window.setInterval(refresh, 4000);
    window.addEventListener('online', refresh);
    window.addEventListener('syncwrite-access-changed', refresh);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener('online', refresh);
      window.removeEventListener('syncwrite-access-changed', refresh);
    };
  }, [doc, user, session.enabled]);
  if (!session.enabled) return { access: { role: 'owner' } as DocumentAccess };
  return result?.doc === doc && result.user === user ? result : null;
}
