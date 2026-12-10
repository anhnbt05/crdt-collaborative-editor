import { createHash, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { RequestError } from '../security/requestSecurity';

/** Temporary operator credential boundary; no user accounts or role system yet. */
export class AdminAccess {
  private readonly expected: Buffer | null;
  constructor(token?: string) {
    const normalized = token?.trim();
    if (token && (!normalized || normalized.length < 32))
      throw new Error('CRDT_ADMIN_TOKEN must contain at least 32 characters');
    this.expected = normalized ? createHash('sha256').update(normalized).digest() : null;
  }
  require(request: IncomingMessage): void {
    if (!this.expected) throw new RequestError(404, 'admin-disabled');
    const authorization = request.headers.authorization || '';
    const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
    const received = createHash('sha256').update(token).digest();
    if (!token || !timingSafeEqual(received, this.expected)) throw new RequestError(401, 'admin-unauthorized');
  }
}
