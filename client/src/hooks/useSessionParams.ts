import { useCallback, useEffect, useState } from 'react';
import { readStorage, writeStorage } from '../utils/storage';

const USER_STORAGE_KEY = 'crdt-editor:user';
const USER_ID_STORAGE_KEY = 'crdt-editor:user-id';

function readUserId(): string {
  try {
    const stored = sessionStorage.getItem(USER_ID_STORAGE_KEY);
    if (stored) return stored;
    const id = crypto.randomUUID();
    sessionStorage.setItem(USER_ID_STORAGE_KEY, id);
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

function readInitialUser(): string {
  const params = new URLSearchParams(window.location.search);
  const fromUrl = params.get('user')?.trim();
  if (fromUrl) return fromUrl;

  const stored = readStorage(USER_STORAGE_KEY)?.trim();
  if (stored) return stored;

  return `User-${Math.random().toString(36).substring(2, 6)}`;
}

function readInitialDoc(): string {
  const params = new URLSearchParams(window.location.search);
  return params.get('doc')?.trim() || '';
}

export function useSessionParams() {
  const [userId] = useState(readUserId);
  const [userName, setUserName] = useState<string>(readInitialUser);
  const [docName, setDocName] = useState<string>(readInitialDoc);

  useEffect(() => {
    const syncFromHistory = () => {
      setDocName(readInitialDoc());
      const user = new URLSearchParams(window.location.search).get('user')?.trim();
      if (user) setUserName(user);
    };
    window.addEventListener('popstate', syncFromHistory);
    return () => window.removeEventListener('popstate', syncFromHistory);
  }, []);

  const renameUser = useCallback(
    (nextName: string) => {
      const trimmed = nextName.trim();
      if (!trimmed || trimmed === userName) return;

      setUserName(trimmed);
      writeStorage(USER_STORAGE_KEY, trimmed);

      const url = new URL(window.location.href);
      url.searchParams.set('user', trimmed);
      window.history.replaceState({}, '', url.toString());
    },
    [userName],
  );

  const switchDoc = useCallback(
    (nextDoc: string) => {
      const trimmed = nextDoc.trim();
      if (trimmed === docName) return;

      const url = new URL(window.location.href);
      if (trimmed) url.searchParams.set('doc', trimmed);
      else url.searchParams.delete('doc');
      if (!url.searchParams.get('user')) {
        url.searchParams.set('user', userName);
      }
      window.history.pushState({}, '', url.toString());
      setDocName(trimmed);
    },
    [docName, userName],
  );

  const buildShareUrl = useCallback(() => {
    const url = new URL(window.location.href);
    url.searchParams.set('doc', docName);
    url.searchParams.delete('user');
    return url.toString();
  }, [docName]);

  return {
    userId,
    userName,
    docName,
    renameUser,
    switchDoc,
    buildShareUrl,
  };
}
