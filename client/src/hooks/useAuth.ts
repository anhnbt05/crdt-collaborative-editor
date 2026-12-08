import { useCallback, useEffect, useRef, useState } from 'react';

export type DocumentRole = 'owner' | 'editor' | 'viewer';

export interface AuthIdentity {
  issuer: string;
  subject: string;
  email?: string;
  displayName?: string;
}

interface AuthState {
  enabled: boolean;
  authenticated: boolean;
  identity: AuthIdentity | null;
  role: DocumentRole | null;
  loading: boolean;
  error: string | null;
}

export function identityKey(identity: AuthIdentity): string {
  return `${identity.issuer}\u0000${identity.subject}`;
}

export function useAuth(docName: string): AuthState & { login: () => void; logout: () => Promise<void>; refresh: () => Promise<void> } {
  const [state, setState] = useState<AuthState>({ enabled: false, authenticated: false, identity: null, role: null, loading: true, error: null });
  const channel = useRef<BroadcastChannel | null>(null);
  const lastIdentity = useRef<string>();
  const requestVersion = useRef(0);
  const refresh = useCallback(async () => {
    const version = ++requestVersion.current;
    setState((current) => ({ ...current, loading: true }));
    try {
      const response = await fetch(`/api/auth/me${docName ? `?doc=${encodeURIComponent(docName)}` : ''}`, { credentials: 'include' });
      if (!response.ok) throw new Error('Không kiểm tra được phiên đăng nhập.');
      const body = await response.json() as Partial<AuthState>;
      if (version !== requestVersion.current) return;
      const identity = body.identity ? identityKey(body.identity) : '';
      if (body.enabled && identity !== lastIdentity.current) channel.current?.postMessage(identity);
      lastIdentity.current = identity;
      setState({ enabled: body.enabled === true, authenticated: body.authenticated === true, identity: body.identity ?? null, role: body.role ?? null, loading: false, error: null });
    } catch (cause) {
      if (version !== requestVersion.current) return;
      setState({ enabled: true, authenticated: false, identity: null, role: null, loading: false, error: cause instanceof Error ? cause.message : 'Không kiểm tra được phiên đăng nhập.' });
    }
  }, [docName]);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    const updates = new BroadcastChannel('crdt-editor-auth');
    channel.current = updates;
    updates.onmessage = (event) => { if (event.data !== lastIdentity.current) void refresh(); };
    return () => { requestVersion.current++; updates.close(); channel.current = null; };
  }, [refresh]);

  const login = useCallback(() => {
    const returnTo = `${window.location.pathname}${window.location.search}`;
    window.location.assign(`/api/auth/login?returnTo=${encodeURIComponent(returnTo)}`);
  }, []);

  const logout = useCallback(async () => {
    const response = await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
    if (!response.ok) throw new Error('Không đăng xuất được. Hãy thử lại.');
    await refresh();
  }, [refresh]);

  return { ...state, login, logout, refresh };
}
