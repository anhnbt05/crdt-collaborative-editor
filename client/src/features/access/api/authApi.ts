import { accessRequest, AccessError, type Session } from '../../../shared/access/session';
import { httpClient } from '../../../shared/http/httpClient';
import type { Account } from '../../../../../shared/access';

export function signInWithIdentifier(identifier: string, password: string) {
  const value = identifier.trim();
  const field = value.includes('@') ? 'email' : 'username';
  return accessRequest<{ user: Account }>(`auth/sign-in/${field}`, { [field]: value, password });
}

export async function submitIdentity(
  session: Session,
  mode: 'login' | 'register',
  body: { identifier: string; name: string; password: string },
) {
  const account = { email: body.identifier.trim(), name: body.name, password: body.password };
  if (!session.features?.managedAuth)
    return accessRequest<{ account: Account }>(`auth/${mode}`, account);
  if (mode === 'register') return accessRequest<{ user: Account }>('auth/sign-up/email', account);
  return signInWithIdentifier(body.identifier, body.password);
}
export async function googleSignIn() {
  const callback = new URL(window.location.href);
  callback.hash = '';
  callback.searchParams.delete('error');
  callback.searchParams.delete('error_description');
  const result = await accessRequest<{ url: string }>('auth/sign-in/social', {
    provider: 'google',
    callbackURL: callback.toString(),
    errorCallbackURL: callback.toString(),
    disableRedirect: true,
  });
  if (!result.url || new URL(result.url).origin !== 'https://accounts.google.com')
    throw new AccessError(502, 'google-unavailable');
  window.location.assign(result.url);
}
export const resendVerification = (email: string) =>
  accessRequest('auth/send-verification-email', { email });
export const requestPasswordReset = (email: string) =>
  accessRequest('auth/request-password-reset', { email, redirectTo: window.location.origin });
export const resetPassword = (token: string, newPassword: string) =>
  accessRequest('auth/reset-password', { token, newPassword });
export async function verifyEmail(token: string) {
  const response = await httpClient('/api/auth/verify-email', { searchParams: { token } });
  if (!response.ok) throw new AccessError(response.status, 'verification-expired');
}
export const signOut = (session: Session) =>
  accessRequest(session.features?.managedAuth ? 'auth/sign-out' : 'auth/logout', {});
export interface AccountSession {
  id: string;
  userAgent: string | null;
  createdAt: string;
  expiresAt: string;
}
export async function listAccountSessions() {
  const sessions = await accessRequest<AccountSession[]>('auth/list-sessions');
  return sessions.map(({ id, userAgent, createdAt, expiresAt }) => ({
    id,
    userAgent,
    createdAt,
    expiresAt,
  }));
}
export const revokeOtherSessions = () => accessRequest('auth/revoke-other-sessions', {});
export function clearAuthAction() {
  const url = new URL(window.location.href);
  url.hash = '';
  url.searchParams.delete('error');
  window.history.replaceState({}, '', url);
  window.dispatchEvent(new Event('syncwrite-auth-action-changed'));
}
