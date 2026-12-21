import { DemoDocumentCapacity } from '../../server/src/infrastructure/collaboration/demoDocumentCapacity';
import { yjsHistoryDocuments } from '../../server/src/infrastructure/collaboration/yjsHistoryDocuments';
import { HocuspocusSessions } from '../../server/src/infrastructure/collaboration/hocuspocusSessions';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { HocuspocusProvider } from '@hocuspocus/provider';
import * as Y from 'yjs';
import { createServer, type CreateServerOptions } from '../../server/src/bootstrap/createServer';
import { DocumentCatalog } from '../../server/src/infrastructure/persistence/documentCatalog';
import { documentStorageKey } from '../../server/src/infrastructure/persistence/documentStorageKey';
import { DocumentAdminService } from '../../server/src/application/services/documentAdmin';
import { FileDocumentPurger } from '../../server/src/infrastructure/persistence/documentPurger';
import { FileDocumentPersistence } from '../../server/src/infrastructure/persistence/fileDocumentPersistence';
import { FileImageStore } from '../../server/src/infrastructure/persistence/fileImageStore';
import { FileHistoryStore } from '../../server/src/infrastructure/persistence/fileHistoryStore';
import { VersionHistoryService } from '../../server/src/application/services/versionHistory';
import { CURRENT_CONTRACT, contractParameters } from '../../shared/compatibility';
import { DOCUMENT_DELETED_CLOSE_CODE, type AdminDocumentList } from '../../shared/documentAdmin';
import { waitForSynced } from './benchmarks/runtime';
import { firstParagraphText, seedRichDocument } from './crdt-structure';
import { administratorAuthorizer, administratorCookie } from '../fixtures/administrator';

const authorization = { Cookie: administratorCookie };
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aHHsAAAAASUVORK5CYII=',
  'base64',
);
const cleanup: Array<() => Promise<unknown> | void> = [];
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

async function temporaryDirectory() {
  const directory = await mkdtemp(join(tmpdir(), 'syncwrite-admin-'));
  cleanup.push(async () => {
    if (!resolve(directory).startsWith(resolve(tmpdir()) + sep))
      throw new Error('Invalid test cleanup directory');
    await rm(directory, { recursive: true, force: true });
  });
  return directory;
}

async function start(options: CreateServerOptions = {}) {
  const directory = options.dataDirectory || (await temporaryDirectory());
  const runtime = createServer({
    authentication: false,
    port: 0,
    quiet: true,
    stopOnSignals: false,
    adminAuthorizer: administratorAuthorizer,
    ...options,
    dataDirectory: directory,
  });
  await runtime.server.listen();
  cleanup.push(() => runtime.server.destroy());
  return { ...runtime, directory };
}

function client(url: string, docId: string) {
  const document = new Y.Doc();
  const provider = new HocuspocusProvider({
    url,
    name: docId,
    document,
    connect: false,
    parameters: { ...contractParameters(CURRENT_CONTRACT), restoreGeneration: 'new' },
    broadcast: false,
    quiet: true,
    preserveConnection: false,
  });
  provider.on('close', ({ event }: { event: { code: number } }) => {
    if (event.code === DOCUMENT_DELETED_CLOSE_CODE) provider.disconnect();
  });
  cleanup.push(() => document.destroy());
  cleanup.push(() => provider.destroy());
  return provider;
}

async function connect(url: string, id: string, title = 'Cùng tên') {
  const provider = client(url, id);
  void provider.connect();
  await waitForSynced(provider);
  provider.document.getMap('documentSettings').set('title', title);
  seedRichDocument(provider.document, [{ text: 'Nội dung được giữ trên thiết bị' }]);
  return provider;
}

const list = async (base: string, parameters = '') =>
  (
    await fetch(base + '/api/admin/documents' + parameters, { headers: authorization })
  ).json() as Promise<AdminDocumentList>;
const remove = (base: string, id: string) =>
  fetch(base + '/api/admin/documents/' + documentStorageKey(id), {
    method: 'DELETE',
    headers: { ...authorization, 'Content-Type': 'application/json' },
    body: JSON.stringify({ confirmation: id }),
  });

it('requires an account authorizer, authenticated cookie, allowed Origin and HTTP method before revealing inventory', async () => {
  const disabled = await start({ adminAuthorizer: undefined });
  expect(
    (await fetch(disabled.server.httpURL + '/api/admin/documents', { headers: authorization }))
      .status,
  ).toBe(404);
  const runtime = await start();
  const url = runtime.server.httpURL + '/api/admin/documents';
  for (const headers of [new Headers(), new Headers({ Authorization: 'Bearer wrong-key' })])
    expect((await fetch(url, { headers })).status).toBe(401);
  const unauthenticated = await fetch(url);
  expect(unauthenticated.headers.get('www-authenticate')).toBeNull();
  expect(unauthenticated.headers.get('cache-control')).toBe('no-store');
  expect(unauthenticated.headers.get('x-robots-tag')).toBe('noindex, nofollow');
  expect((await fetch(url + '?token=obsolete-key')).status).toBe(401);
  expect(
    (await fetch(url, { headers: { ...authorization, Origin: 'https://foreign.example' } })).status,
  ).toBe(403);
  expect((await fetch(url, { headers: authorization, method: 'POST' })).status).toBe(405);
  expect((await list(runtime.server.httpURL)).totalCreated).toBe(0);
});

it('counts same-title documents separately, includes open unsaved documents and supports filtering and pagination', async () => {
  const runtime = await start();
  const first = crypto.randomUUID();
  const second = crypto.randomUUID();
  await connect(runtime.server.webSocketURL, first);
  await connect(runtime.server.webSocketURL, second);
  await vi.waitFor(async () =>
    expect((await list(runtime.server.httpURL)).documents.map((entry) => entry.title)).toEqual([
      'Cùng tên',
      'Cùng tên',
    ]),
  );
  const inventory = await list(runtime.server.httpURL);
  expect(inventory).toMatchObject({ totalCreated: 2, activeCount: 2, deletedCount: 0 });
  expect(new Set(inventory.documents.map((entry) => entry.docId))).toEqual(
    new Set([first, second]),
  );
  expect(
    inventory.documents.every((entry) => entry.connectedUsers === 1 && entry.createdAt !== null),
  ).toBe(true);
  expect((await list(runtime.server.httpURL, '?q=' + first)).totalMatches).toBe(1);
  expect((await list(runtime.server.httpURL, '?pageSize=1&page=2')).documents).toHaveLength(1);
  expect(
    (
      await fetch(runtime.server.httpURL + '/api/admin/documents?page=0', {
        headers: authorization,
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await fetch(runtime.server.httpURL + '/api/admin/documents/' + documentStorageKey(first), {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmation: first }),
      })
    ).status,
  ).toBe(401);
  expect((await list(runtime.server.httpURL)).activeCount).toBe(2);
});

it('deletes active state, history and images, rejects stale links and retains tombstones after server restart', async () => {
  const runtime = await start();
  const id = crypto.randomUUID();
  const provider = await connect(runtime.server.webSocketURL, id, 'Tài liệu để xóa');
  const query = new URLSearchParams({
    doc: id,
    ...contractParameters(CURRENT_CONTRACT),
    restoreGeneration: '0',
  });
  const uploaded = await fetch(runtime.server.httpURL + '/api/images?' + query, {
    method: 'POST',
    headers: { 'Content-Type': 'image/png' },
    body: new Uint8Array(png).buffer,
  });
  expect(uploaded.status).toBe(201);
  const { src } = (await uploaded.json()) as { src: string };
  await vi.waitFor(
    async () =>
      expect(
        (
          (await (
            await fetch(runtime.server.httpURL + '/api/history?doc=' + id)
          ).json()) as unknown[]
        ).length,
      ).toBeGreaterThan(0),
    { timeout: 5000 },
  );
  provider.document.getMap('documentSettings').set('title', 'Queued save must not recreate this');
  const closed = new Promise<number>((resolve) =>
    provider.on('close', ({ event }: { event: { code: number } }) => resolve(event.code)),
  );
  const missingConfirmation = await fetch(
    runtime.server.httpURL + '/api/admin/documents/' + documentStorageKey(id),
    {
      method: 'DELETE',
      headers: { ...authorization, 'Content-Type': 'application/json' },
      body: '{}',
    },
  );
  expect(missingConfirmation.status).toBe(400);
  expect((await remove(runtime.server.httpURL, id)).status).toBe(200);
  expect(await closed).toBe(DOCUMENT_DELETED_CLOSE_CODE);
  expect((await fetch(runtime.server.httpURL + '/api/history?doc=' + id)).status).toBe(410);
  expect((await fetch(runtime.server.httpURL + src)).status).toBe(410);
  expect(await list(runtime.server.httpURL, '?status=all')).toMatchObject({
    totalCreated: 1,
    activeCount: 0,
    deletedCount: 1,
  });
  expect(await new FileDocumentPersistence(runtime.directory).load(id)).toBeUndefined();
  expect(await readdir(join(runtime.directory, 'history')).catch(() => [])).not.toContain(
    documentStorageKey(id),
  );
  expect(await readdir(join(runtime.directory, 'images'))).not.toContain(documentStorageKey(id));
  const retry = client(runtime.server.webSocketURL, id);
  const rejected = new Promise<number>((resolve) =>
    retry.on('close', ({ event }: { event: { code: number } }) => resolve(event.code)),
  );
  void retry.connect();
  expect(await rejected).toBe(DOCUMENT_DELETED_CLOSE_CODE);
  await runtime.server.destroy();
  const restarted = await start({ dataDirectory: runtime.directory });
  const afterRestart = client(restarted.server.webSocketURL, id);
  const rejectedAgain = new Promise<number>((resolve) =>
    afterRestart.on('close', ({ event }: { event: { code: number } }) => resolve(event.code)),
  );
  void afterRestart.connect();
  expect(await rejectedAgain).toBe(DOCUMENT_DELETED_CLOSE_CODE);
  expect((await list(restarted.server.httpURL)).totalCreated).toBe(1);
  expect(await new FileDocumentPersistence(runtime.directory).load(id)).toBeUndefined();
});

it('isolates history by document after deleting default-doc through admin and restarting', async () => {
  const runtime = await start();
  const active = 'Tài liệu & bản nháp #1';
  const query = new URLSearchParams({ doc: active });
  const legacy = await connect(runtime.server.webSocketURL, 'default-doc');
  const author = await connect(runtime.server.webSocketURL, active);
  const history = async () => {
    const response = await fetch(runtime.server.httpURL + '/api/history?' + query);
    return (await response.json()) as Array<{ id: string }>;
  };
  await vi.waitFor(async () => expect(await history()).toHaveLength(1), { timeout: 8000 });
  const [{ id }] = await history();
  firstParagraphText(author.document).insert(0, 'Later edit ');
  await vi.waitFor(async () => expect(await history()).toHaveLength(2), { timeout: 8000 });
  legacy.disconnect();
  author.disconnect();
  expect((await remove(runtime.server.httpURL, 'default-doc')).status).toBe(200);
  await runtime.server.destroy();

  const restarted = await start({ dataDirectory: runtime.directory });
  const base = restarted.server.httpURL + '/api/history';
  const post = (path: string, body: object) =>
    fetch(base + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  for (const path of ['', '/revision', '/preview?id=' + id, '/compare?from=' + id + '&to=live']) {
    const separator = path.includes('?') ? '&' : '?';
    expect((await fetch(base + path)).status, path).toBe(410);
    expect((await fetch(base + path + separator + query)).status, path).toBe(200);
  }
  const preview = await fetch(base + '/preview?' + query + '&id=' + id);
  const { precondition } = (await preview.json()) as { precondition: string };
  const metadata = { id, metadataVersion: 0, pinned: true, name: 'Bản đầu' };
  const restore = { id, contract: CURRENT_CONTRACT, precondition };
  for (const [path, body] of [
    ['/metadata', metadata],
    ['/restore', restore],
  ] as const) {
    const deleted = await post(path + '?' + query, { ...body, docName: 'default-doc' });
    expect(deleted.status).toBe(410);
    expect(await deleted.json()).toMatchObject({ error: 'document-deleted' });
    const result = await post(path, { ...body, docName: active });
    expect(result.status).toBe(200);
    expect(await result.json()).toMatchObject({ applied: true });
  }
  const entries = (await (await fetch(base + '?' + query)).json()) as Array<{
    id: string;
    kind: string;
  }>;
  expect(entries[0].kind).toBe('restore');
  expect(entries.find((entry) => entry.id === id)).toMatchObject({ pinned: true, name: 'Bản đầu' });
  const current = await fetch(base + '/compare?' + query + '&from=' + id + '&to=live');
  expect(await current.json()).toMatchObject({ hasChanges: false });
  expect(await new FileDocumentPersistence(runtime.directory).load('default-doc')).toBeUndefined();
});

it('imports legacy hashed files without inventing original IDs or creation dates', async () => {
  const directory = await temporaryDirectory();
  const document = new Y.Doc();
  seedRichDocument(document, [{ text: 'Legacy data' }]);
  const persistence = new FileDocumentPersistence(directory);
  await persistence.store('legacy-unknown', Y.encodeStateAsUpdate(document));
  document.destroy();
  const runtime = await start({ dataDirectory: directory });
  const inventory = await list(runtime.server.httpURL);
  expect(inventory.documents[0]).toMatchObject({
    docId: null,
    createdAt: null,
    storageKey: documentStorageKey('legacy-unknown'),
  });
  const key = inventory.documents[0].storageKey;
  const result = await fetch(runtime.server.httpURL + '/api/admin/documents/' + key, {
    method: 'DELETE',
    headers: { ...authorization, 'Content-Type': 'application/json' },
    body: JSON.stringify({ confirmation: key }),
  });
  expect(result.status).toBe(200);
  expect(await persistence.load('legacy-unknown')).toBeUndefined();
});

it('keeps a failed purge fenced and makes cleanup retries idempotent', async () => {
  const runtime = await start();
  const doc = new Y.Doc();
  const id = crypto.randomUUID();
  const persistence = new FileDocumentPersistence(runtime.directory);
  await persistence.store(id, Y.encodeStateAsUpdate(doc));
  await runtime.catalog.register(id, doc);
  doc.destroy();
  let fail = true;
  const purger = new FileDocumentPurger(
    runtime.directory,
    persistence,
    new FileImageStore(join(runtime.directory, 'images')),
  );
  const service = new DocumentAdminService({
    catalog: runtime.catalog,
    sessions: new HocuspocusSessions(runtime.server),
    versions: { retire: async (_id, task) => task() },
    releaseCapacity: async () => {},
    purge: async (key) => {
      if (fail) throw new Error('disk unavailable');
      await purger.purge(key);
    },
  });
  expect(await service.delete(documentStorageKey(id), id)).toEqual({
    deleted: true,
    cleanupPending: true,
  });
  expect(() => runtime.catalog.requireActive(id)).toThrow('document-deleted');
  const reopened = new DocumentCatalog(runtime.directory);
  await reopened.ready();
  expect(() => reopened.requireActive(id)).toThrow('document-deleted');
  expect(await persistence.load(id)).toBeDefined();
  const capacity = new DemoDocumentCapacity(runtime.directory, 1, reopened.deletedKeys());
  await expect(capacity.reserve('new-document')).resolves.toBeUndefined();
  fail = false;
  expect(await service.delete(documentStorageKey(id), id)).toEqual({
    deleted: true,
    cleanupPending: false,
  });
  expect(await service.list({ status: 'all' })).toMatchObject({ totalCreated: 1, deletedCount: 1 });
  expect(await persistence.load(id)).toBeUndefined();
});

it('fails closed on damaged tombstones and stops catalog writes after shutdown', async () => {
  const directory = await temporaryDirectory();
  await writeFile(
    join(directory, 'document-catalog.json'),
    '{"version":1,"documents":[{"storageKey":"invalid"}]}',
  );
  await expect(new DocumentCatalog(directory).ready()).rejects.toThrow('Invalid document catalog');
  await rm(join(directory, 'document-catalog.json'));
  const catalog = new DocumentCatalog(directory);
  await catalog.ready();
  await catalog.close();
  const document = new Y.Doc();
  await catalog.register('late-store-callback', document);
  document.destroy();
  expect(await readFile(join(directory, 'document-catalog.json')).catch(() => null)).toBeNull();
});

it('waits for an in-flight save and prevents a later debounced save from recreating files', async () => {
  const directory = await temporaryDirectory();
  let release!: () => void;
  let entered!: () => void;
  const enteredPromise = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  class DelayedPersistence extends FileDocumentPersistence {
    override async store(name: string, state: Uint8Array, generation?: number) {
      entered();
      await gate;
      await super.store(name, state, generation);
    }
  }
  const persistence = new DelayedPersistence(directory);
  const versions = new VersionHistoryService(
    persistence,
    new FileHistoryStore(join(directory, 'history')),
    { documents: yjsHistoryDocuments, newToken: () => crypto.randomUUID() },
  );
  const images = new FileImageStore(join(directory, 'images'));
  const purger = new FileDocumentPurger(directory, persistence, images);
  const document = new Y.Doc();
  cleanup.push(() => document.destroy());
  const id = crypto.randomUUID();
  await versions.load(id, document);
  seedRichDocument(document, [{ text: 'In-flight state' }]);
  const saving = versions.save(id, document);
  await enteredPromise;
  let purged = false;
  const retiring = versions.retire(id, async () => {
    await purger.purge(documentStorageKey(id));
    purged = true;
  });
  expect(purged).toBe(false);
  release();
  await saving;
  await retiring;
  expect(await versions.save(id, document)).toBe(0);
  expect(await persistence.load(id)).toBeUndefined();
  expect(
    await readFile(join(directory, 'history', documentStorageKey(id), 'index.json')).catch(
      () => null,
    ),
  ).toBeNull();
});

it('lists document owners, rejects removed user actions and deletes only users without active documents', async () => {
  const runtime = await start({ authentication: true });
  const base = runtime.server.httpURL;
  const registerResponse = await fetch(base + '/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'owner@example.com',
      name: 'Chủ Sở Hữu',
      password: 'secret-password-123',
    }),
  });
  expect(registerResponse.status).toBe(200);
  const cookie = registerResponse.headers.get('set-cookie')?.split(';')[0] ?? '';
  const { account } = (await registerResponse.json()) as {
    account: { id: string; email: string; name: string };
  };

  const createResponse = await fetch(base + '/api/documents', {
    method: 'POST',
    headers: { Cookie: cookie },
  });
  expect(createResponse.status).toBe(201);
  const { docName } = (await createResponse.json()) as { docName: string };
  await runtime.catalog.register(docName, new Y.Doc());

  const documents = await list(base, '?q=' + encodeURIComponent('owner@example.com'));
  expect(documents.totalMatches).toBe(1);
  expect(documents.documents[0].owner).toEqual(account);

  const usersList = (await (
    await fetch(base + '/api/admin/users', { headers: authorization })
  ).json()) as {
    totalUsers: number;
    activeSessionUsers: number;
    users: Array<{
      id: string;
      email: string;
      name: string;
      ownedDocuments: number;
      activeSessions: number;
    }>;
  };
  expect(usersList).toMatchObject({ totalUsers: 1, activeSessionUsers: 1 });
  expect(usersList.users[0]).toMatchObject({
    id: account.id,
    email: 'owner@example.com',
    ownedDocuments: 1,
    activeSessions: 1,
  });

  const patchResponse = await fetch(base + '/api/admin/users/' + account.id, {
    method: 'PATCH',
    headers: { ...authorization, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Tên Mới', newPassword: 'new-password-456' }),
  });
  expect(patchResponse.status).toBe(405);
  expect(patchResponse.headers.get('allow')).toBe('DELETE');
  const revokeResponse = await fetch(base + '/api/admin/users/' + account.id + '/revoke-sessions', {
    method: 'POST',
    headers: authorization,
  });
  expect(revokeResponse.status).toBe(404);

  const sessionAfterRejectedActions = await (
    await fetch(base + '/api/auth/session', { headers: { Cookie: cookie } })
  ).json();
  expect(sessionAfterRejectedActions).toMatchObject({ enabled: true, account });

  const blockedDelete = await fetch(base + '/api/admin/users/' + account.id, {
    method: 'DELETE',
    headers: { ...authorization, 'Content-Type': 'application/json' },
    body: JSON.stringify({ confirmation: 'owner@example.com' }),
  });
  expect(blockedDelete.status).toBe(409);

  expect((await remove(base, docName)).status).toBe(200);
  const deletedUser = await fetch(base + '/api/admin/users/' + account.id, {
    method: 'DELETE',
    headers: { ...authorization, 'Content-Type': 'application/json' },
    body: JSON.stringify({ confirmation: 'owner@example.com' }),
  });
  expect(deletedUser.status).toBe(200);
  expect(await deletedUser.json()).toEqual({ deleted: true });
});
