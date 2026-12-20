import assert from 'node:assert/strict';
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
import * as Y from 'yjs';
import {
  closeProviders,
  providerFor,
  startBenchmarkServer,
  waitForDocsConverged,
  waitForSynced,
} from './benchmarks/runtime';
import { CURRENT_CONTRACT } from '../../shared/compatibility';
import { firstParagraphText, normalizedRichDocument, seedRichDocument } from './crdt-structure';

async function latestSnapshot(http: string) {
  const response = await fetch(http + '/api/history?doc=deployment-smoke');
  assert.equal(response.status, 200);
  const entries = await response.json() as Array<{ id: string; kind: string }>;
  return entries[0];
}

async function waitForSavedVersion(http: string, previousId?: string) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const entry = await latestSnapshot(http);
    if (entry && entry.id !== previousId) return entry;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error('Compiled server did not persist a new history entry');
}

const directory = await mkdtemp(join(tmpdir(), 'syncwrite-bundle-'));
const entryPath = join(directory, 'server.mjs');
// This directory has no node_modules: runtime dependencies must actually be bundled.
await copyFile(resolve('../server/dist/server.mjs'), entryPath);
let runtime: Awaited<ReturnType<typeof startBenchmarkServer>> | undefined;
const providers: ReturnType<typeof providerFor>[] = [];
const documents: Y.Doc[] = [];
const connect = async () => {
  const document = new Y.Doc();
  documents.push(document);
  const provider = providerFor(runtime!.url, 'deployment-smoke', document);
  providers.push(provider);
  await waitForSynced(provider);
  return document;
};
try {
  runtime = await startBenchmarkServer({ entryPath, dataDirectory: join(directory, 'data') });
  const http = runtime.url.replace('ws:', 'http:');
  assert.equal((await fetch(`${http}/healthz`)).status, 200);
  const first = await connect();
  const second = await connect();
  seedRichDocument(first, [{ text: 'A compiled deployment survives restart', marks: { bold: true } }]);
  const expected = normalizedRichDocument(first);
  await waitForDocsConverged([first, second], expected);
  const original = await waitForSavedVersion(http);
  await closeProviders(providers.splice(0));
  await runtime.stop();
  runtime = await startBenchmarkServer({ entryPath, dataDirectory: join(directory, 'data') });
  const reopened = await connect();
  assert.equal(normalizedRichDocument(reopened), expected);
  firstParagraphText(reopened).insert(0, 'Later edit ');
  const changed = normalizedRichDocument(reopened);
  const peer = await connect();
  await waitForDocsConverged([reopened, peer], changed);
  await waitForSavedVersion(runtime.url.replace('ws:', 'http:'), original.id);
  await closeProviders(providers.splice(0));
  await runtime.stop();
  runtime = await startBenchmarkServer({ entryPath, dataDirectory: join(directory, 'data') });
  const restartedHttp = runtime.url.replace('ws:', 'http:');
  const history = restartedHttp + '/api/history';
  const differsFromOriginal = async () => {
    const comparison = await fetch(`${history}/compare?doc=deployment-smoke&from=${original.id}&to=live`);
    assert.equal(comparison.status, 200);
    return (await comparison.json() as { hasChanges: boolean }).hasChanges;
  };
  assert.equal(await differsFromOriginal(), true);
  const preview = await fetch(`${history}/preview?doc=deployment-smoke&id=${original.id}`);
  assert.equal(preview.status, 200);
  const { precondition } = await preview.json() as { precondition: string };
  const restored = await fetch(history + '/restore', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ docName: 'deployment-smoke', id: original.id, contract: CURRENT_CONTRACT, precondition }),
  });
  assert.equal(restored.status, 200);
  assert.deepEqual(await restored.json(), { ok: true, applied: true });
  assert.equal((await latestSnapshot(restartedHttp)).kind, 'restore');
  assert.equal(await differsFromOriginal(), false);
  await runtime.stop();
  runtime = await startBenchmarkServer({
    entryPath,
    dataDirectory: join(directory, 'data'),
    environment: {
      NODE_ENV: 'production',
      CRDT_PUBLIC_DEMO: 'true',
      CRDT_ALLOWED_ORIGINS: 'https://deployment.invalid',
      NODE_OPTIONS: '--max-old-space-size=384',
    },
  });
  const productionHttp = runtime.url.replace('ws:', 'http:');
  assert.equal((await fetch(`${productionHttp}/healthz`)).status, 200);
  assert.equal((await fetch(`${productionHttp}/api/metrics`)).status, 404);
  const registration = await fetch(`${productionHttp}/api/auth/register`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'deployment@example.com', name: 'Deployment smoke', password: 'deployment-smoke-password' }),
  });
  assert.equal(registration.status, 200);
  const cookie = registration.headers.get('set-cookie')!;
  assert.match(cookie, /; Secure/);
  const headers = { Cookie: cookie.split(';')[0] };
  const created = await fetch(`${productionHttp}/api/documents`, { method: 'POST', headers });
  assert.equal(created.status, 201);
  const { docName } = await created.json() as { docName: string };
  assert.equal((await fetch(`${productionHttp}/api/history?doc=${docName}`)).status, 403);
  assert.equal((await fetch(`${productionHttp}/api/history?doc=${docName}`, { headers })).status, 200);

  console.log(
    'Standalone server bundle passed HTTP, two-client sync, restart, history restore and production startup checks.',
  );
} finally {
  await closeProviders(providers);
  documents.forEach((document) => document.destroy());
  await runtime?.stop();
  if (
    !resolve(directory).startsWith(resolve(tmpdir()) + sep) ||
    !basename(directory).startsWith('syncwrite-bundle-')
  )
    throw new Error('Unexpected cleanup directory');
  await rm(directory, { recursive: true, force: true });
}
// Provider retry timers may outlive disconnected sockets; all owned resources are closed above.
process.exit(0);
