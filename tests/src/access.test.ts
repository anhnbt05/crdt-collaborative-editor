import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider';
import WebSocket from 'ws';
import * as Y from 'yjs';
import { createServer } from '../../server/src/bootstrap/createServer';
import { FileAccessService } from '../../server/src/infrastructure/security/fileAccess';
import { FileImageStore } from '../../server/src/infrastructure/persistence/fileImageStore';
import { FileDocumentPersistence } from '../../server/src/infrastructure/persistence/fileDocumentPersistence';
import { CURRENT_CONTRACT, RESTORE_CLOSE_CODE, contractParameters } from '../../shared/compatibility';
import { waitForSynced } from './benchmarks/runtime';
import { firstParagraphText, seedRichDocument } from './crdt-structure';

const cleanup: Array<() => void | Promise<unknown>> = [];
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});
async function start() {
  const directory = await mkdtemp(join(tmpdir(), 'syncwrite-access-'));
  cleanup.push(() => rm(directory, { recursive: true, force: true }));
  const runtime = createServer({ port: 0, dataDirectory: directory, quiet: true, stopOnSignals: false });
  await runtime.server.listen();
  cleanup.push(() => runtime.server.destroy());
  const request = (path: string, cookie = '', body?: object) =>
    fetch(`${runtime.server.httpURL}/api/${path}`, {
      headers: { Cookie: cookie, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
    });
  const register = async (email: string, password = 'strong-password-123') => {
    const response = await request('auth/register', '', { email, name: email, password });
    expect(response.status).toBe(200);
    expect(response.headers.get('set-cookie')).toContain('HttpOnly');
    return response.headers.get('set-cookie')!.split(';')[0];
  };
  const create = async (cookie: string) => {
    const response = await request('documents', cookie, {});
    expect(response.status).toBe(201);
    return (await response.json()).docName as string;
  };
  const client = (docName: string, cookie: string) => {
    class CookieSocket extends WebSocket {
      constructor(url: string) {
        super(url, { headers: { Cookie: cookie } });
      }
    }
    const document = new Y.Doc();
    const socket = new HocuspocusProviderWebsocket({
      url: runtime.server.webSocketURL,
      WebSocketPolyfill: CookieSocket,
      parameters: { ...contractParameters(CURRENT_CONTRACT), restoreGeneration: 'new' },
      connect: false,
      quiet: true,
    });
    const provider = new HocuspocusProvider({
      name: docName,
      document,
      websocketProvider: socket,
      connect: false,
      token: 'cookie-session',
      broadcast: false,
      preserveConnection: false,
      quiet: true,
    });
    cleanup.push(() => {
      provider.destroy();
      socket.destroy();
      document.destroy();
    });
    return provider;
  };
  return { ...runtime, directory, request, register, create, client };
}

it('isolates REST resources, invitations, roles and durable login sessions', async () => {
  const { request, register, create, directory } = await start();
  const owner = await register('owner@example.com', 'a');
  const viewer = await register('viewer@example.com');
  const other = await register('other@example.com');
  const doc = await create(owner);
  const accessPath = `documents/access?doc=${doc}`;
  const commentPath = `documents/comments?doc=${doc}`;
  expect((await request('documents', '', {})).status).toBe(401);
  expect((await request(accessPath, other)).status).toBe(403);
  expect((await request(`history?doc=${doc}`, other)).status).toBe(403);
  expect((await request(`history/preview?doc=${doc}&id=secret`, other)).status).toBe(403);
  expect((await request(`history/compare?doc=${doc}&from=x&to=live`, other)).status).toBe(403);
  expect((await request(`history/revision?doc=${doc}`, other)).status).toBe(403);
  expect((await request('history/restore', other, { docName: doc })).status).toBe(403);
  expect((await request('history/metadata', other, { docName: doc, id: 'x' })).status).toBe(403);
  expect((await request(`images?doc=${doc}`, other, {})).status).toBe(403);
  const images = new FileImageStore(join(directory, 'images'));
  const image = await images.store(doc, new Uint8Array([255, 216, 255, 0]), 'image/jpeg');
  expect((await request(image.slice('/api/'.length), other)).status).toBe(403);
  expect((await request(image.slice('/api/'.length), owner)).status).toBe(200);
  const invitation = await (await request(accessPath, owner, { email: 'VIEWER@example.com', role: 'viewer' })).json();
  expect(invitation.invitationToken).toMatch(/^[a-f0-9]{64}$/);
  expect((await request(accessPath, viewer)).status).toBe(403);
  expect((await request(`documents/accept?doc=${doc}`, other, { invitation: invitation.invitationToken })).status).toBe(
    403,
  );
  expect(
    (await request(`documents/accept?doc=${doc}`, viewer, { invitation: invitation.invitationToken })).status,
  ).toBe(200);
  expect(
    (await request(`documents/accept?doc=${doc}`, viewer, { invitation: invitation.invitationToken })).status,
  ).toBe(403);
  expect(await (await request(accessPath, viewer)).json()).toEqual({ role: 'viewer' });
  expect((await request(`history?doc=${doc}`, viewer)).status).toBe(200);
  expect((await request('history/restore', viewer, { docName: doc })).status).toBe(403);
  expect((await request(`images?doc=${doc}`, viewer, {})).status).toBe(403);
  expect((await request(commentPath, viewer, { text: 'denied' })).status).toBe(403);
  expect((await request(accessPath, viewer, { linkRole: 'editor' })).status).toBe(403);
  expect((await request(accessPath, owner, { email: 'viewer@example.com', role: 'commenter' })).status).toBe(200);
  expect((await request(commentPath, viewer, { text: 'Allowed comment' })).status).toBe(200);
  expect(await (await request(commentPath, owner)).json()).toMatchObject([
    { text: 'Allowed comment', author: 'viewer@example.com' },
  ]);
  expect((await request('history/metadata', viewer, { docName: doc, id: 'x' })).status).toBe(403);
  expect((await request(accessPath, owner, { linkRole: 'viewer' })).status).toBe(200);
  expect(await (await request(accessPath)).json()).toEqual({ role: 'viewer' });
  expect((await request(commentPath, '', { text: 'Guest denied' })).status).toBe(403);
  await request(accessPath, owner, { linkRole: 'commenter' });
  expect((await request(commentPath, '', { text: 'Guest comment' })).status).toBe(200);
  expect((await request(accessPath, owner, { linkRole: null })).status).toBe(200);
  expect((await request(accessPath)).status).toBe(403);
  const reopened = new FileAccessService(directory);
  expect(reopened.info(doc, reopened.token(owner)).role).toBe('owner');
  expect((await request('auth/login', '', { email: 'owner@example.com', password: 'incorrect-password' })).status).toBe(
    401,
  );
  expect((await request('auth/logout', owner, {})).status).toBe(200);
  expect((await request(accessPath, owner)).status).toBe(403);
  expect(await (await request('auth/session', owner)).json()).toEqual({ enabled: true, account: null });
  const login = await request('auth/login', '', { email: 'owner@example.com', password: 'a' });
  expect(login.status).toBe(200);
  const newSession = login.headers.get('set-cookie')!.split(';')[0];
  expect((await request(accessPath, newSession)).status).toBe(200);
  const secondLogin = (
    await request('auth/login', '', { email: 'owner@example.com', password: 'a' })
  ).headers
    .get('set-cookie')!
    .split(';')[0];
  const changed = await request('auth/account', newSession, {
    name: 'Updated Owner',
    password: 'a',
    newPassword: 'b',
  });
  expect(changed.status).toBe(200);
  expect(await changed.json()).toMatchObject({ account: { name: 'Updated Owner' } });
  expect((await request(accessPath, secondLogin)).status).toBe(403);
  expect(
    (await request('auth/login', '', { email: 'owner@example.com', password: 'a' })).status,
  ).toBe(401);
  expect(
    (await request('auth/login', '', { email: 'owner@example.com', password: 'b' })).status,
  ).toBe(200);
});

it('rejects unauthorized WebSockets and prevents read-only CRDT updates, including after permission changes', async () => {
  const { request, register, create, client, server } = await start();
  const ownerCookie = await register('owner@example.com');
  const collaborator = await register('col@example.com');
  const doc = await create(ownerCookie);
  const accessPath = `documents/access?doc=${doc}`;
  const denied = client(doc, '');
  const rejected = new Promise<string>((resolve) => {
    denied.on('authenticationFailed', ({ reason }: { reason: string }) => resolve(reason));
    denied.on('close', ({ event }: { event: { reason: string } }) => resolve(event.reason));
  });
  void denied.connect();
  expect(await rejected).toBe('access-denied');
  denied.disconnect();
  expect(server.documents.has(doc)).toBe(false);
  const owner = client(doc, ownerCookie);
  void owner.connect();
  await waitForSynced(owner);
  owner.document.getText('test').insert(0, 'secret');
  await vi.waitFor(() => expect(server.documents.get(doc)?.getText('test').toString()).toBe('secret'));
  const invite = await (await request(accessPath, ownerCookie, { email: 'col@example.com', role: 'viewer' })).json();
  expect(
    (await request(`documents/accept?doc=${doc}`, collaborator, { invitation: invite.invitationToken })).status,
  ).toBe(200);
  const viewer = client(doc, collaborator);
  void viewer.connect();
  await waitForSynced(viewer);
  expect(viewer.document.getText('test').toString()).toBe('secret');
  viewer.document.getText('test').insert(6, ' malicious');
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(server.documents.get(doc)?.getText('test').toString()).toBe('secret');
  const promoted = new Promise<number>((resolve) =>
    viewer.on('close', ({ event }: { event: { code: number } }) => resolve(event.code)),
  );
  viewer.configuration.websocketProvider.shouldConnect = false;
  await request(accessPath, ownerCookie, { email: 'col@example.com', role: 'editor' });
  expect(await promoted).toBe(4403);
  viewer.disconnect();
  const editor = client(doc, collaborator);
  void editor.connect();
  await waitForSynced(editor);
  editor.document.getText('test').insert(6, ' edit');
  await vi.waitFor(() => expect(owner.document.getText('test').toString()).toBe('secret edit'));
  const revoked = new Promise<number>((resolve) =>
    editor.on('close', ({ event }: { event: { code: number } }) => resolve(event.code)),
  );
  editor.configuration.websocketProvider.shouldConnect = false;
  await request(accessPath, ownerCookie, { email: 'col@example.com', role: null });
  expect(await revoked).toBe(4403);
  editor.disconnect();
  const logout = new Promise<number>((resolve) =>
    owner.on('close', ({ event }: { event: { code: number } }) => resolve(event.code)),
  );
  owner.configuration.websocketProvider.shouldConnect = false;
  await request('auth/logout', ownerCookie, {});
  expect(await logout).toBe(4403);
  owner.disconnect();
});

it('preserves the identity and existing Yjs state of a legacy document until an operator assigns its owner', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'syncwrite-access-migration-'));
  cleanup.push(() => rm(directory, { recursive: true, force: true }));
  const persistence = new FileDocumentPersistence(directory);
  const document = new Y.Doc();
  document.getText('content').insert(0, 'Existing content');
  const update = Y.encodeStateAsUpdate(document);
  document.destroy();
  await persistence.store('legacy-doc', update, 3);
  const access = new FileAccessService(directory);
  const { token } = await access.register({ email: 'owner@example.com', name: 'Owner', password: 'strong-password-123' }, '');
  expect(() => access.require('legacy-doc', token)).toThrow('access-denied');
  access.assignLegacy('legacy-doc', 'owner@example.com');
  expect(access.info('legacy-doc', token)).toMatchObject({ role: 'owner', legacyDrafts: true, linkRole: null });
  expect(() => access.assignLegacy('legacy-doc', 'owner@example.com')).toThrow();
  const stored = await persistence.loadRecord('legacy-doc');
  expect(stored?.restoreGeneration).toBe(3);
  expect(Array.from(stored!.update)).toEqual(Array.from(update));
  const restarted = new FileAccessService(directory);
  expect(restarted.require('legacy-doc', token)).toBe('owner');
  expect(() => restarted.require('legacy-doc', '')).toThrow('access-denied');
});

it('preserves authorized history restoration and keeps readers read-only across generations', async () => {
  const { request, register, create, client, server } = await start();
  const ownerCookie = await register('owner@example.com');
  const doc = await create(ownerCookie);
  const owner = client(doc, ownerCookie);
  void owner.connect();
  await waitForSynced(owner);
  seedRichDocument(owner.document, [{ text: 'Original' }]);
  let id = '';
  await vi.waitFor(async () => {
    const entries = await (await request(`history?doc=${doc}`, ownerCookie)).json() as Array<{ id: string }>;
    expect(entries.length).toBeGreaterThan(0);
    id = entries[0].id;
  }, { timeout: 10000 });
  firstParagraphText(owner.document).insert(8, ' changed');
  await vi.waitFor(() => expect(firstParagraphText(server.documents.get(doc)!).toString()).toBe('Original changed'));
  const preview = await (await request(`history/preview?doc=${doc}&id=${id}`, ownerCookie)).json();
  const restoreBody = { docName: doc, id, contract: CURRENT_CONTRACT, precondition: preview.precondition };
  await request(`documents/access?doc=${doc}`, ownerCookie, { linkRole: 'viewer' });
  expect((await request('history/restore', '', restoreBody)).status).toBe(403);
  const viewer = client(doc, '');
  void viewer.connect();
  await waitForSynced(viewer);
  expect(firstParagraphText(viewer.document).toString()).toBe('Original changed');
  const restored = new Promise<number>(resolve => owner.on('close', ({ event }: { event: { code: number } }) => resolve(event.code)));
  owner.configuration.websocketProvider.shouldConnect = false;
  viewer.configuration.websocketProvider.shouldConnect = false;
  expect((await request('history/restore', ownerCookie, restoreBody)).status).toBe(200);
  expect(await restored).toBe(RESTORE_CLOSE_CODE);
  const reconnected = client(doc, '');
  void reconnected.connect();
  await waitForSynced(reconnected);
  expect(firstParagraphText(reconnected.document).toString()).toBe('Original');
  firstParagraphText(reconnected.document).insert(8, ' malicious');
  await new Promise(resolve => setTimeout(resolve, 200));
  expect(firstParagraphText(server.documents.get(doc)!).toString()).toBe('Original');
});
