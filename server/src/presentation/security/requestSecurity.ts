import type { IncomingMessage } from 'node:http';

import { RequestError } from '../../domain/requestError';
export { RequestError };

export interface SecurityOptions {
  allowedOrigins?: string[];
  publicDemo?: boolean;
  maxConnections?: number;
  maxDocuments?: number;
  requestsPerMinute?: number;
  messagesPerMinute?: number;
  maxPayloadBytes?: number;
}

/** A bounded, per-process limiter. Never trusts forwarded IP headers. */
class WindowLimiter {
  private readonly windows = new Map<
    string,
    { count: number; expires: number }
  >();

  constructor(
    private readonly limit: number,
    private readonly maxKeys = 4096,
  ) {}

  allow(key: string): boolean {
    const now = Date.now();
    const current = this.windows.get(key);
    if (current && current.expires > now) return ++current.count <= this.limit;
    if (this.windows.size >= this.maxKeys) {
      for (const [id, window] of this.windows)
        if (window.expires <= now) this.windows.delete(id);
      if (this.windows.size >= this.maxKeys && !this.windows.has(key))
        return false;
    }
    this.windows.set(key, { count: 1, expires: now + 60_000 });
    return true;
  }
}

export function requireDocumentName(name: string): void {
  if (
    !name.trim() ||
    Buffer.byteLength(name, 'utf8') > 1024 ||
    /[\u0000-\u001f\u007f]/u.test(name)
  ) {
    throw new RequestError(400, 'invalid-document-name');
  }
}

export function readSecurityEnvironment(
  env: NodeJS.ProcessEnv = process.env,
): SecurityOptions {
  const allowedOrigins = (env.CRDT_ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  for (const origin of allowedOrigins) {
    const url = new URL(origin);
    if (url.origin !== origin || !['http:', 'https:'].includes(url.protocol))
      throw new Error(
        'CRDT_ALLOWED_ORIGINS must contain exact HTTP(S) origins',
      );
  }
  const publicDemo = env.CRDT_PUBLIC_DEMO === 'true';
  if (
    env.NODE_ENV === 'production' &&
    (allowedOrigins.length === 0 ||
      allowedOrigins.some((origin) => !origin.startsWith('https://')))
  ) {
    throw new Error('Production requires explicit HTTPS CRDT_ALLOWED_ORIGINS.');
  }
  return { allowedOrigins, publicDemo };
}

export class RequestSecurity {
  readonly maxConnections: number;
  readonly maxDocuments: number;
  readonly maxPayloadBytes: number;
  readonly publicDemo: boolean;
  private readonly origins: Set<string>;
  private readonly requests: WindowLimiter;
  private readonly authAttempts = new WindowLimiter(20);
  private readonly upgrades: WindowLimiter;
  private readonly messages: WindowLimiter;

  constructor(options: SecurityOptions = {}) {
    this.origins = new Set(options.allowedOrigins ?? []);
    this.publicDemo = options.publicDemo ?? false;
    this.maxConnections = options.maxConnections ?? 200;
    this.maxDocuments = options.maxDocuments ?? 100;
    this.maxPayloadBytes = options.maxPayloadBytes ?? 1024 * 1024;
    this.requests = new WindowLimiter(
      options.requestsPerMinute ?? (this.publicDemo ? 600 : 6000),
    );
    this.messages = new WindowLimiter(options.messagesPerMinute ?? 6000);
    this.upgrades = new WindowLimiter(this.publicDemo ? 120 : 2000);
  }

  private checkOrigin(request: IncomingMessage, websocket: boolean): void {
    const origin = request.headers.origin;
    if (origin === undefined) {
      if (websocket && this.publicDemo)
        throw new RequestError(403, 'origin-required');
      return;
    }
    if (this.origins.size > 0) {
      if (!this.origins.has(origin))
        throw new RequestError(403, 'origin-not-allowed');
      return;
    }
    // Local development still rejects foreign browser origins and DNS rebinding hosts.
    try {
      const url = new URL(origin);
      if (
        !['http:', 'https:'].includes(url.protocol) ||
        !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
      )
        throw new Error();
      const host = new URL(`http://${request.headers.host}`).hostname;
      if (!['localhost', '127.0.0.1', '[::1]'].includes(host))
        throw new Error();
    } catch {
      throw new RequestError(403, 'origin-not-allowed');
    }
  }

  checkRequest(request: IncomingMessage): void {
    if ((request.url?.length ?? 0) > 4096)
      throw new RequestError(414, 'url-too-long');
    this.checkOrigin(request, false);
    const googleCallbackNavigation =
      request.method === 'GET' &&
      request.url?.split('?', 1)[0] === '/api/auth/callback/google' &&
      request.headers['sec-fetch-mode'] === 'navigate' &&
      request.headers['sec-fetch-dest'] === 'document';
    // Google returns via cross-site navigation; Better Auth still validates state and cookies.
    if (
      request.headers['sec-fetch-site'] === 'cross-site' &&
      !googleCallbackNavigation
    )
      throw new RequestError(403, 'cross-site-request');
    if (
      /^\/api\/auth\/(?:register|login|account)(?:\?|$)/.test(
        request.url ?? '',
      ) &&
      !this.authAttempts.allow(request.socket.remoteAddress ?? 'unknown')
    )
      throw new RequestError(429, 'authentication-rate-exceeded');
    if (!this.requests.allow(request.socket.remoteAddress ?? 'unknown'))
      throw new RequestError(429, 'request-rate-exceeded');
  }

  checkUpgrade(request: IncomingMessage, connectionCount: number): void {
    if ((request.url?.length ?? 0) > 4096)
      throw new RequestError(414, 'url-too-long');
    this.checkOrigin(request, true);
    if (connectionCount >= this.maxConnections)
      throw new RequestError(503, 'connection-limit');
    if (!this.upgrades.allow(request.socket.remoteAddress ?? 'unknown'))
      throw new RequestError(429, 'connection-rate-exceeded');
  }

  checkMessage(socketId: string, update: Uint8Array): void {
    if (update.byteLength > this.maxPayloadBytes)
      throw { code: 1009, reason: 'message-too-large' };
    if (!this.messages.allow(socketId))
      throw { code: 1008, reason: 'message-rate-exceeded' };
  }
}

/** Bound memory for JSON and binary request bodies, including chunked uploads. */
export function readRequestBody(
  request: IncomingMessage,
  limit: number,
  tooLargeReason = 'body-too-large',
): Promise<Buffer> {
  if (Number(request.headers['content-length']) > limit)
    throw new RequestError(413, tooLargeReason);
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    request.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        reject(new RequestError(413, tooLargeReason));
        return;
      }
      chunks.push(chunk);
    });
    request.on('error', reject);
    request.on('aborted', () =>
      reject(new RequestError(400, 'request-aborted')),
    );
    request.on('end', () => {
      if (size <= limit) resolve(Buffer.concat(chunks));
    });
  });
}

/** Reject malformed or oversized JSON before any state-changing operation. */
export async function readJsonBody(
  request: IncomingMessage,
  limit = 64 * 1024,
): Promise<Record<string, unknown>> {
  if (
    request.headers['content-type']?.split(';')[0].trim().toLowerCase() !==
      'application/json' ||
    request.headers['content-encoding']
  )
    throw new RequestError(415, 'json-content-type-required');
  const bytes = await readRequestBody(request, limit);
  try {
    const body: unknown = JSON.parse(bytes.toString('utf8'));
    if (body === null || typeof body !== 'object' || Array.isArray(body))
      throw new Error();
    return body as Record<string, unknown>;
  } catch {
    throw new RequestError(400, 'invalid-json-body');
  }
}
