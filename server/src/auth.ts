import { createHash, randomBytes } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';

export interface VerifiedIdentity {
  issuer: string;
  subject: string;
  email?: string;
  emailVerified?: boolean;
  displayName?: string;
}

export interface SessionContext {
  identity: VerifiedIdentity;
  token: string;
  expiresAt: number;
}

export interface AuthOptions {
  enabled?: boolean;
  required?: boolean;
  issuer?: string;
  clientId?: string;
  clientSecret?: string;
  redirectUri?: string;
  sessionTtlMs?: number;
  now?: () => number;
  identityResolver?: (request: IncomingMessage) => VerifiedIdentity | null | Promise<VerifiedIdentity | null>;
}

const SESSION_COOKIE = 'crdt-editor-session';
const DEFAULT_SESSION_TTL = 8 * 60 * 60 * 1000;
const AUTH_STATE_TTL = 10 * 60 * 1000;

export class AuthError extends Error {
  constructor(readonly reason: string, readonly status = 401) {
    super(reason);
  }
}

interface SessionRecord extends SessionContext {}

export class SessionStore {
  private readonly sessions = new Map<string, SessionRecord>();

  constructor(private readonly options: { ttlMs?: number; now?: () => number } = {}) {}

  create(identity: VerifiedIdentity, now = this.now()): string {
    const token = randomBytes(32).toString('base64url');
    this.sessions.set(token, { identity, token, expiresAt: now + (this.options.ttlMs ?? DEFAULT_SESSION_TTL) });
    return token;
  }

  get(token: string | null | undefined, now = this.now()): SessionContext | null {
    if (!token) return null;
    const session = this.sessions.get(token);
    if (!session || session.expiresAt <= now) {
      if (session) this.sessions.delete(token);
      return null;
    }
    return session;
  }

  revoke(token: string | null | undefined): void {
    if (token) this.sessions.delete(token);
  }

  private now(): number {
    return this.options.now?.() ?? Date.now();
  }
}

interface OidcMetadata {
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
  issuer: string;
  token_endpoint_auth_methods_supported?: string[];
}

interface LoginTransaction {
  nonce: string;
  verifier: string;
  returnTo: string;
  createdAt: number;
}

export interface LoginRedirect {
  url: string;
  stateCookie: string;
}

export function readCookie(request: IncomingMessage, name: string): string | null {
  const header = request.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const [key, ...value] = part.trim().split('=');
    if (key === name) {
      try { return decodeURIComponent(value.join('=')); }
      catch { return null; }
    }
  }
  return null;
}

function base64Url(value: Uint8Array): string {
  return Buffer.from(value).toString('base64url');
}

function randomValue(): string {
  return randomBytes(32).toString('base64url');
}

function identityFromPayload(payload: JWTPayload, issuer: string): VerifiedIdentity {
  if (typeof payload.sub !== 'string' || !payload.sub) throw new AuthError('invalid-identity');
  return {
    issuer,
    subject: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : undefined,
    emailVerified: payload.email_verified === true,
    displayName: typeof payload.name === 'string' ? payload.name
      : typeof payload.preferred_username === 'string' ? payload.preferred_username : undefined,
  };
}

export class AuthService {
  readonly enabled: boolean;
  readonly required: boolean;
  readonly sessions: SessionStore;
  private readonly options: AuthOptions;
  private readonly transactions = new Map<string, LoginTransaction>();
  private metadataPromise: Promise<OidcMetadata> | null = null;
  private jwks: ReturnType<typeof createRemoteJWKSet> | null = null;

  constructor(options: AuthOptions = {}) {
    this.options = options;
    this.enabled = options.enabled ?? Boolean(options.issuer && options.clientId && options.redirectUri);
    this.required = options.required ?? true;
    this.sessions = new SessionStore({ ttlMs: options.sessionTtlMs, now: options.now });
  }

  async resolve(request: IncomingMessage): Promise<SessionContext | null> {
    if (this.options.identityResolver) {
      const identity = await this.options.identityResolver(request);
      return identity ? { identity, token: '', expiresAt: this.now() + (this.options.sessionTtlMs ?? DEFAULT_SESSION_TTL) } : null;
    }
    return this.sessions.get(readCookie(request, SESSION_COOKIE), this.now());
  }

  createSession(identity: VerifiedIdentity, now = this.now()): SessionContext {
    const token = this.sessions.create(identity, now);
    return this.sessions.get(token, now)!;
  }

  revoke(request: IncomingMessage): void {
    this.sessions.revoke(readCookie(request, SESSION_COOKIE));
  }

  sessionCookie(token: string, secure: boolean): string {
    const parts = [`${SESSION_COOKIE}=${encodeURIComponent(token)}`, 'HttpOnly', 'Path=/', 'SameSite=Lax', `Max-Age=${Math.floor((this.options.sessionTtlMs ?? DEFAULT_SESSION_TTL) / 1000)}`];
    if (secure) parts.push('Secure');
    return parts.join('; ');
  }

  clearCookie(secure: boolean): string {
    const parts = [`${SESSION_COOKIE}=`, 'HttpOnly', 'Path=/', 'SameSite=Lax', 'Max-Age=0'];
    if (secure) parts.push('Secure');
    return parts.join('; ');
  }

  async beginLogin(returnTo: string): Promise<LoginRedirect> {
    if (!this.enabled || !this.options.issuer || !this.options.clientId || !this.options.redirectUri) {
      throw new AuthError('auth-not-configured', 503);
    }
    const metadata = await this.metadata();
    for (const [key, value] of this.transactions) {
      if (value.createdAt + AUTH_STATE_TTL <= this.now()) this.transactions.delete(key);
    }
    if (this.transactions.size >= 1000) throw new AuthError('login-busy', 503);
    const state = randomValue();
    const transaction = { nonce: randomValue(), verifier: randomValue(), returnTo: safeReturnTo(returnTo), createdAt: this.now() };
    this.transactions.set(state, transaction);
    const challenge = base64Url(createHash('sha256').update(transaction.verifier).digest());
    const url = `${metadata.authorization_endpoint}?${new URLSearchParams({
      client_id: this.options.clientId,
      redirect_uri: this.options.redirectUri,
      response_type: 'code',
      scope: 'openid profile email',
      state,
      nonce: transaction.nonce,
      code_challenge: challenge,
      code_challenge_method: 'S256',
    })}`;
    return { url, stateCookie: `crdt-editor-auth-state=${encodeURIComponent(state)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${Math.floor(AUTH_STATE_TTL / 1000)}` };
  }

  async completeLogin(params: URLSearchParams, expectedState: string | null): Promise<{ session: SessionContext; returnTo: string }> {
    const state = params.get('state');
    const code = params.get('code');
    const transaction = state ? this.transactions.get(state) : undefined;
    if (!transaction || transaction.createdAt + AUTH_STATE_TTL <= this.now() || !code || state !== expectedState) throw new AuthError('invalid-login-state');
    this.transactions.delete(state!);
    const metadata = await this.metadata();
    const body = new URLSearchParams({
      grant_type: 'authorization_code', code, redirect_uri: this.options.redirectUri!,
      client_id: this.options.clientId!, code_verifier: transaction.verifier,
    });
    const headers: Record<string, string> = { 'Content-Type': 'application/x-www-form-urlencoded' };
    if (this.options.clientSecret) {
      const methods = metadata.token_endpoint_auth_methods_supported ?? ['client_secret_basic'];
      if (methods.includes('client_secret_basic')) {
        const encode = (value: string) => new URLSearchParams({ value }).toString().slice(6);
        headers.Authorization = `Basic ${Buffer.from(`${encode(this.options.clientId!)}:${encode(this.options.clientSecret)}`).toString('base64')}`;
      } else if (methods.includes('client_secret_post')) {
        body.set('client_secret', this.options.clientSecret);
      } else {
        throw new AuthError('unsupported-token-auth-method', 503);
      }
    }
    const response = await fetch(metadata.token_endpoint, {
      method: 'POST',
      signal: AbortSignal.timeout(10000),
      headers,
      body,
    });
    if (!response.ok) throw new AuthError('login-token-exchange-failed', 502);
    const tokens = await response.json() as { id_token?: unknown };
    if (typeof tokens.id_token !== 'string') throw new AuthError('missing-id-token', 502);
    const identity = await this.verifyIdToken(tokens.id_token, metadata, transaction.nonce);
    return { session: this.createSession(identity), returnTo: transaction.returnTo };
  }

  private async verifyIdToken(token: string, metadata: OidcMetadata, nonce: string): Promise<VerifiedIdentity> {
    this.jwks ??= createRemoteJWKSet(new URL(metadata.jwks_uri));
    const verified = await jwtVerify(token, this.jwks, {
      issuer: metadata.issuer, audience: this.options.clientId, algorithms: ['RS256', 'ES256'],
      requiredClaims: ['sub', 'exp', 'iat', 'nonce'], currentDate: new Date(this.now()),
    });
    const issuedAt = verified.payload.iat;
    if (typeof issuedAt !== 'number' || !Number.isInteger(issuedAt) || issuedAt > Math.floor(this.now() / 1000) + 60) throw new AuthError('invalid-issued-at');
    if (verified.payload.nonce !== nonce) throw new AuthError('invalid-login-nonce');
    if ((Array.isArray(verified.payload.aud) && verified.payload.aud.length > 1 || verified.payload.azp !== undefined) && verified.payload.azp !== this.options.clientId) throw new AuthError('invalid-authorized-party');
    return identityFromPayload(verified.payload, metadata.issuer);
  }

  private async metadata(): Promise<OidcMetadata> {
    if (!this.options.issuer) throw new AuthError('auth-not-configured', 503);
    this.metadataPromise ??= fetch(`${this.options.issuer.replace(/\/$/, '')}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(10000) }).then(async (response) => {
      if (!response.ok) throw new AuthError('oidc-discovery-failed', 503);
      const metadata = await response.json() as Partial<OidcMetadata>;
      if (metadata.issuer !== this.options.issuer || !metadata.authorization_endpoint || !metadata.token_endpoint || !metadata.jwks_uri) throw new AuthError('invalid-oidc-discovery', 503);
      return metadata as OidcMetadata;
    }).catch(() => {
      this.metadataPromise = null;
      throw new AuthError('oidc-discovery-failed', 503);
    });
    return this.metadataPromise;
  }

  private now(): number {
    return this.options.now?.() ?? Date.now();
  }
}

function safeReturnTo(value: string): string {
  try {
    const url = new URL(value, 'http://localhost');
    return url.origin === 'http://localhost' ? url.pathname + url.search : '/';
  } catch {
    return '/';
  }
}

export { SESSION_COOKIE };
