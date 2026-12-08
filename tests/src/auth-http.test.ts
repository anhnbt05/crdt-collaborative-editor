import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { createServer, type ServerRuntime } from '../../server/src/createServer';
import { migrateAccess } from '../../server/src/migrateAccess';
import { FileDocumentPersistence } from '../../server/src/persistence';
import { startOidcProvider } from '../fixtures/oidc';

const cleanup: Array<() => Promise<unknown>> = [];
afterEach(async () => { for (const close of cleanup.splice(0).reverse()) await close(); });

async function setup(clientSecret?: string) {
  const directory = await mkdtemp(join(tmpdir(), 'crdt-oidc-'));
  cleanup.push(() => rm(directory, { recursive: true, force: true }));
  const provider = await startOidcProvider();
  cleanup.push(provider.close);
  let now = Date.now();
  const options = { issuer: provider.issuer, clientId: 'test-client', clientSecret, redirectUri: 'http://127.0.0.1/api/auth/callback', sessionTtlMs: 60000, now: () => now };
  const runtime = createServer({ port: 0, dataDirectory: directory, auth: options, quiet: true, stopOnSignals: false });
  await runtime.server.listen();
  options.redirectUri = `${runtime.server.httpURL}/api/auth/callback`;
  cleanup.push(() => runtime.server.destroy());
  const call = (path: string, cookie = '', method = 'GET', body?: unknown) => fetch(`${runtime.server.httpURL}${path}`, {
    method, headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual',
  });
  return { runtime, provider, directory, call, expire: () => { now += 60001; } };
}

async function login(runtime: ServerRuntime, subject = 'alice', previousCookie = '') {
  const start = await fetch(`${runtime.server.httpURL}/api/auth/login?returnTo=%2F%3Fdoc%3Dsecret`, { redirect: 'manual' });
  expect(start.status).toBe(302);
  const stateCookie = start.headers.getSetCookie()[0].split(';')[0];
  const approval = new URL(start.headers.get('Location')!);
  approval.pathname = '/approve';
  approval.searchParams.set('subject', subject);
  const approved = await fetch(approval, { redirect: 'manual' });
  const callback = await fetch(approved.headers.get('Location')!, { headers: { Cookie: [stateCookie, previousCookie].filter(Boolean).join('; ') }, redirect: 'manual' });
  return { response: callback, cookie: callback.headers.getSetCookie()[0]?.split(';')[0] ?? '' };
}

describe('verified authentication and document APIs', () => {
  it.each([undefined, ['client_secret_basic'], ['client_secret_post']])('uses provider token endpoint authentication %j', async (methods) => {
    const secret = 'secret:+ with spaces';
    const { runtime, provider } = await setup(secret);
    provider.controls.clientSecret = secret;
    provider.controls.tokenAuthMethods = methods;
    expect((await login(runtime)).response.status).toBe(302);
    expect(provider.controls.lastTokenAuth).toBe(methods?.[0] ?? 'client_secret_basic');
  });

  it('verifies OIDC and enforces all document entry points, invitations and ownership', async () => {
    const { runtime, call, provider } = await setup();
    const alice = await login(runtime);
    expect(alice.response.status).toBe(302);
    expect(alice.response.headers.get('Location')).toBe('/?doc=secret');
    expect(alice.response.headers.get('set-cookie')).toContain('HttpOnly');
    expect(alice.response.headers.get('Location')).not.toContain('session');
    expect((await call('/api/documents', alice.cookie, 'POST', { docName: 'secret' })).status).toBe(200);
    const bob = await login(runtime, 'bob');
    for (const path of ['/api/history?doc=secret', '/api/history/preview?doc=secret&id=x', '/api/history/compare?doc=secret', '/api/history/revision?doc=secret', '/api/access?doc=secret']) {
      expect((await call(`${path}&userId=alice`, bob.cookie)).status).toBe(403);
      expect((await call(path)).status).toBe(401);
    }
    for (const path of ['/api/history/metadata', '/api/history/restore']) {
      expect((await call(path, bob.cookie, 'POST', { docName: 'secret', id: 'x', userId: 'alice' })).status).toBe(403);
    }
    expect((await call('/api/access', alice.cookie, 'POST', { docName: 'secret', email: 'bob@example.test', role: 'editor' })).status).toBe(200);
    expect((await call('/api/history?doc=secret', bob.cookie)).status).toBe(403);
    provider.controls.claims = { email_verified: false };
    const unverified = await login(runtime, 'bob');
    expect((await call('/api/history?doc=secret', unverified.cookie)).status).toBe(403);
    provider.controls.claims = {};
    const invited = await login(runtime, 'bob');
    expect((await call('/api/history?doc=secret', invited.cookie)).status).toBe(200);
    expect((await call('/api/history/restore', invited.cookie, 'POST', { docName: 'secret' })).status).toBe(403);
    expect((await call('/api/access', alice.cookie, 'PATCH', { docName: 'secret', issuer: provider.issuer, subject: 'alice', role: 'viewer' })).status).toBe(409);
    expect((await call('/api/access', alice.cookie, 'DELETE', { docName: 'secret', issuer: provider.issuer, subject: 'alice' })).status).toBe(409);
    expect((await call('/api/access', alice.cookie, 'PATCH', { docName: 'secret', issuer: provider.issuer, subject: 'alice', role: 'owner' })).status).toBe(400);
    expect((await call('/api/access', alice.cookie, 'PATCH', { docName: 'secret', issuer: provider.issuer, subject: 'bob', role: 'owner' })).status).toBe(200);
    expect((await call('/api/history?doc=secret', alice.cookie)).status).toBe(403);
    expect((await call('/api/access?doc=secret', invited.cookie)).status).toBe(200);
  });

  it.each([{ iss: 'https://forged.test' }, { aud: 'wrong-client' }, { nonce: 'wrong' }, { exp: 1 }, { exp: undefined }, { iat: 9999999999 }, { sub: '' }, { azp: 'wrong-client' }])('rejects invalid signed identity claims %j', async (claims) => {
    const { runtime, provider, call } = await setup();
    provider.controls.claims = claims;
    const result = await login(runtime);
    expect(result.response.status).toBeGreaterThanOrEqual(400);
    expect(result.cookie).toBe('');
    expect(await (await call('/api/auth/me')).json()).toMatchObject({ authenticated: false });
    expect(await result.response.text()).not.toContain('eyJ');
  });

  it('keeps valid sessions until expiry during an IdP outage and revokes logout sessions', async () => {
    const { runtime, call, provider, expire } = await setup();
    const alice = await login(runtime);
    await call('/api/documents', alice.cookie, 'POST', { docName: 'secret' });
    const bob = await login(runtime, 'bob');
    provider.controls.available = false;
    expect((await call('/api/history?doc=secret', alice.cookie)).status).toBe(200);
    const forged = await call('/api/history?doc=secret&userId=alice', 'crdt-editor-session=forged');
    expect(forged.status).toBe(401);
    const logout = await call('/api/auth/logout', bob.cookie, 'POST');
    expect(logout.headers.get('set-cookie')).toContain('Max-Age=0');
    expect(await (await call('/api/auth/me', bob.cookie)).json()).toMatchObject({ authenticated: false });
    expire();
    expect((await call('/api/history?doc=secret', alice.cookie)).status).toBe(401);
  });

  it('revokes the previous browser session when a login replaces its identity', async () => {
    const { runtime, call } = await setup();
    const alice = await login(runtime);
    const bob = await login(runtime, 'bob', alice.cookie);
    expect(bob.response.status).toBe(302);
    expect(await (await call('/api/auth/me', alice.cookie)).json()).toMatchObject({ authenticated: false });
    expect(await (await call('/api/auth/me', bob.cookie)).json()).toMatchObject({ authenticated: true, identity: { subject: 'bob' } });
  });

  it('rejects callback state forgery and cross-site mutations, then recovers discovery', async () => {
    const { runtime, provider, call } = await setup();
    expect((await call('/api/auth/callback?state=forged&code=forged')).status).toBe(401);
    expect((await call('/api/auth/callback?state=forged&code=forged', 'crdt-editor-auth-state=%ZZ')).status).toBe(401);
    const attack = await fetch(`${runtime.server.httpURL}/api/auth/logout`, { method: 'POST', headers: { Origin: 'https://attacker.test' } });
    expect(attack.status).toBe(403);
    provider.controls.available = false;
    expect((await call('/api/auth/login')).status).toBe(503);
    provider.controls.available = true;
    expect((await login(runtime)).response.status).toBe(302);
  });

  it('migrates legacy ownership explicitly, repeatably and without changing content', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'crdt-migration-'));
    cleanup.push(() => rm(directory, { recursive: true, force: true }));
    const persistence = new FileDocumentPersistence(directory);
    const document = new Y.Doc();
    document.getText('content').insert(0, 'preserved legacy document');
    await persistence.store('legacy', Y.encodeStateAsUpdate(document));
    document.destroy();
    const before = await persistence.load('legacy');
    expect(await migrateAccess(directory)).toMatchObject({ documents: [{ docName: null }] });
    const mapping = join(directory, 'mapping.json');
    const owner = { issuer: 'https://issuer.test', subject: 'operator-mapped-owner' };
    await writeFile(mapping, JSON.stringify([{ docName: 'legacy', owner }]));
    expect(await migrateAccess(directory, mapping)).toMatchObject({ applied: false });
    await expect(readFile(join(directory, 'document-access.json'))).rejects.toMatchObject({ code: 'ENOENT' });
    await migrateAccess(directory, mapping, true);
    await migrateAccess(directory, mapping, true);
    const runtime = createServer({ port: 0, dataDirectory: directory, quiet: true, stopOnSignals: false });
    await runtime.server.listen();
    cleanup.push(() => runtime.server.destroy());
    const session = runtime.auth.createSession(owner);
    const response = await fetch(`${runtime.server.httpURL}/api/history?doc=legacy`, { headers: { Cookie: `crdt-editor-session=${session.token}` } });
    expect(response.status).toBe(200);
    expect(await persistence.load('legacy')).toEqual(before);
    await writeFile(mapping, JSON.stringify([{ docName: 'legacy', owner: { ...owner, subject: 'different' } }]));
    await expect(migrateAccess(directory, mapping, true)).rejects.toMatchObject({ reason: 'document-already-owned' });
  });
});
