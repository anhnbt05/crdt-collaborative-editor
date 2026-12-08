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
import { normalizedRichDocument, seedRichDocument } from './crdt-structure';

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
  const deadline = Date.now() + 15_000;
  while ((await (await fetch(`${http}/api/history?doc=deployment-smoke`)).json()).length === 0) {
    if (Date.now() > deadline) throw new Error('Compiled server did not persist history');
    await new Promise((resolveWait) => setTimeout(resolveWait, 50));
  }
  await closeProviders(providers.splice(0));
  await runtime.stop();
  runtime = await startBenchmarkServer({ entryPath, dataDirectory: join(directory, 'data') });
  const reopened = await connect();
  assert.equal(normalizedRichDocument(reopened), expected);
  await closeProviders(providers.splice(0));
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
  console.log(
    'Standalone server bundle: HTTP, two-client CRDT sync, persistence, restart and bounded production startup passed.',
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
