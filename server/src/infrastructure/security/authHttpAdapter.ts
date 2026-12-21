import { toNodeHandler } from 'better-auth/node';
import type { onRequestPayload } from '@hocuspocus/server';
import type { ManagedAuth } from './managedAuth';
import { assertDatabaseReady } from '../database/readiness';
import type { Database } from '../database/connection';

/** Mount the library's native routes before the legacy-compatible access routes. */
export function managedAuthHttp(identity: ManagedAuth, db: Database) {
  const handler = toNodeHandler(identity.auth);
  return async ({ request, response }: onRequestPayload, url: URL) => {
    if (url.pathname === '/api/readiness') {
      await assertDatabaseReady(db);
      response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      response.end(
        JSON.stringify({
          status: 'ready',
          database: 'postgresql',
          email: identity.mailConfigured,
          google: identity.google,
        }),
      );
      throw undefined;
    }
    if (
      !url.pathname.startsWith('/api/auth/') ||
      ['/api/auth/session', '/api/auth/account'].includes(url.pathname)
    )
      return;
    if (/^\/api\/auth\/(?:request-password-reset|reset-password)(?:\/|$)/.test(url.pathname)) {
      response.writeHead(404, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify({ error: 'not-found' }));
      throw undefined;
    }
    if (
      !identity.mailConfigured &&
      ['/api/auth/sign-up/email', '/api/auth/send-verification-email'].includes(url.pathname)
    ) {
      response.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify({ error: 'email-not-configured' }));
      throw undefined;
    }
    await handler(request, response);
    throw undefined;
  };
}
