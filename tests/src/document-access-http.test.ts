import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { HocuspocusProvider } from '@hocuspocus/provider';
import * as Y from 'yjs';
import { createServer } from '../../server/src/createServer';
import { FileDocumentAccessStore } from '../../server/src/documentAccess';
import type { VerifiedIdentity } from '../../server/src/auth';
import { CURRENT_CONTRACT, contractParameters } from '../../shared/compatibility';
import { waitForSynced } from './benchmarks/runtime';
import { FileDocumentPersistence } from '../../server/src/persistence';

const alice: VerifiedIdentity = { issuer: 'https://issuer.example', subject: 'alice', email: 'alice@example.test', displayName: 'Alice' };
const bob: VerifiedIdentity = { issuer: 'https://issuer.example', subject: 'bob', email: 'bob@example.test', displayName: 'Bob' };
const cleanup: Array<() => void | Promise<unknown>> = [];

afterEach(async () => { for (const close of cleanup.splice(0).reverse()) await close(); });

function identityFromRequest(request: { headers: Record<string, string | string[] | undefined>; url?: string }): VerifiedIdentity | null {
  const value = request.headers['x-test-user'];
  if (value === 'alice') return alice;
  if (value === 'bob') return bob;
  const testUser = new URL(request.url ?? '/', 'http://localhost').searchParams.get('testUser');
  if (testUser === 'alice') return alice;
  if (testUser === 'bob') return bob;
  return null;
}

describe('document access HTTP boundary', () => {
  it('locks unconfigured deployments and prevents first-opener claims of legacy content', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'crdt-legacy-access-'));
    cleanup.push(() => rm(directory, { recursive: true, force: true }));
    const persistence = new FileDocumentPersistence(directory);
    const document = new Y.Doc();
    document.getText('content').insert(0, 'legacy private content');
    await persistence.store('legacy', Y.encodeStateAsUpdate(document));
    document.destroy();
    const runtime = createServer({ port: 0, dataDirectory: directory, quiet: true, stopOnSignals: false });
    await runtime.server.listen();
    cleanup.push(() => runtime.server.destroy());
    expect((await fetch(`${runtime.server.httpURL}/api/history?doc=legacy`)).status).toBe(401);
    const session = runtime.auth.createSession(alice);
    const response = await fetch(`${runtime.server.httpURL}/api/documents`, {
      method: 'POST',
      headers: { Cookie: `crdt-editor-session=${session.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ docName: 'legacy' }),
    });
    expect(response.status).toBe(409);
    expect((await fetch(`${runtime.server.httpURL}/api/history?doc=legacy`, { headers: { Cookie: `crdt-editor-session=${session.token}` } })).status).toBe(403);
  });
  it('requires verified identity and applies owner/editor/viewer API permissions', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'crdt-access-http-'));
    cleanup.push(() => rm(directory, { recursive: true, force: true }));
    const access = new FileDocumentAccessStore(directory);
    await access.createDocument('doc', alice);
    await access.grant('doc', bob, 'viewer');
    const runtime = createServer({
      port: 0,
      dataDirectory: directory,
      access,
      auth: { enabled: true, required: true, identityResolver: identityFromRequest },
      quiet: true,
      stopOnSignals: false,
    });
    await runtime.server.listen();
    cleanup.push(() => runtime.server.destroy());

    const url = `${runtime.server.httpURL}/api/history?doc=doc`;
    expect((await fetch(url)).status).toBe(401);
    expect((await fetch(url, { headers: { 'x-test-user': 'bob' } })).status).toBe(200);
    expect((await fetch(url, { headers: { 'x-test-user': 'mallory' } })).status).toBe(401);

    const metadata = await fetch(`${runtime.server.httpURL}/api/history/metadata`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'bob' },
      body: JSON.stringify({ docName: 'doc', id: 'missing', name: 'Nope' }),
    });
    expect(metadata.status).toBe(403);

    const members = await fetch(`${runtime.server.httpURL}/api/access?doc=doc`, { headers: { 'x-test-user': 'alice' } });
    expect(members.status).toBe(200);
    expect(await members.json()).toMatchObject({ members: [{ role: 'owner' }, { role: 'viewer' }] });

    const viewerDocument = new Y.Doc();
    const viewer = new HocuspocusProvider({
      url: runtime.server.webSocketURL,
      name: 'doc',
      document: viewerDocument,
      broadcast: false,
      quiet: true,
      parameters: { ...contractParameters(CURRENT_CONTRACT), restoreGeneration: 'new', testUser: 'bob' },
    });
    cleanup.push(() => { viewer.destroy(); viewerDocument.destroy(); });
    await waitForSynced(viewer);
    viewerDocument.getText('content').insert(0, 'forbidden');
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(runtime.server.documents.get('doc')?.getText('content').toString()).toBe('');
  });
});
