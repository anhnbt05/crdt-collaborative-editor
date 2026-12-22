import { useCallback, useEffect, useState } from 'react';
import { readStorage, writeStorage } from '../../shared/utils/storage';
import { getDocumentTitle } from '../../shared/utils/documentName';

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

function documentSession(name: string, initialTitle?: string) {
  return { name, title: initialTitle || getDocumentTitle(name), initialTitle };
}

export function useSessionParams() {
  const [userId] = useState(readUserId);
  const [userName, setUserName] = useState<string>(readInitialUser);
  const [activeDocument, setActiveDocument] = useState(() => documentSession(readInitialDoc()));
  const { name: docName, title: docTitle, initialTitle } = activeDocument;
  const setDocTitle = useCallback((title: string) => {
    setActiveDocument(current => current.name === docName ? { ...current, title } : current);
  }, [docName]);

  useEffect(() => {
    // Accept old incoming display-name links once, then keep identity local.
    writeStorage(USER_STORAGE_KEY, userName);
    const url = new URL(window.location.href);
    url.searchParams.delete('user');
    window.history.replaceState({}, '', url.toString());
  }, [userName]);

  useEffect(() => {
    const syncFromHistory = () => {
      setActiveDocument(documentSession(readInitialDoc()));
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
      url.searchParams.delete('user');
      window.history.replaceState({}, '', url.toString());
    },
    [userName],
  );

  const switchDoc = useCallback(
    (nextDoc: string, title?: string, invitation?: string) => {
      const trimmed = nextDoc.trim();
      if (trimmed === docName && !invitation) return;

      const url = new URL(window.location.href);
      if (trimmed) url.searchParams.set('doc', trimmed);
      else url.searchParams.delete('doc');
      url.searchParams.delete('user');
      url.hash = invitation ? new URLSearchParams({ invite: invitation }).toString() : '';
      window.history.pushState({}, '', url.toString());
      setActiveDocument(documentSession(trimmed, title));
      if (invitation) window.dispatchEvent(new Event('syncwrite-access-changed'));
    },
    [docName],
  );

  const buildShareUrl = useCallback(() => {
    const url = new URL(window.location.href);
    url.searchParams.set('doc', docName);
    url.hash = '';
    url.searchParams.delete('user');
    return url.toString();
  }, [docName]);

  return {
    userId,
    userName,
    docName,
    docTitle,
    initialTitle,
    setDocTitle,
    renameUser,
    switchDoc,
    buildShareUrl,
  };
}
