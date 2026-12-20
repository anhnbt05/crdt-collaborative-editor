import { yjsHistoryDocuments } from '../../server/src/infrastructure/collaboration/yjsHistoryDocuments';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as Y from 'yjs';
import { afterEach, expect, it, vi } from 'vitest';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { createServer } from '../../server/src/bootstrap/createServer';
import { FileHistoryStore } from '../../server/src/infrastructure/persistence/fileHistoryStore';
import { FileDocumentPersistence } from '../../server/src/infrastructure/persistence/fileDocumentPersistence';
import { VersionHistoryService } from '../../server/src/application/services/versionHistory';
import { contentHash } from '../../server/src/infrastructure/collaboration/historyContent';
import { CURRENT_CONTRACT, contractParameters } from '../../shared/compatibility';
import type { HistoryComparison } from '../../shared/historyComparison';
import { firstParagraphText, seedRichDocument } from './crdt-structure';
import { waitForSynced } from './benchmarks/runtime';

const cleanup: Array<() => void | Promise<unknown>> = [];
afterEach(async () => { vi.restoreAllMocks(); for (const close of cleanup.splice(0).reverse()) await close(); });

it('compares actual WS-accepted live, excludes an offline replica, stays readonly and cannot bypass restore', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'crdt-http-compare-'));
  cleanup.push(() => rm(directory, { recursive: true, force: true }));
  const persistence = new FileDocumentPersistence(directory);
  const history = new FileHistoryStore(join(directory, 'history'));
  const service = new VersionHistoryService(persistence, history, { documents: yjsHistoryDocuments, newToken: () => crypto.randomUUID() });
  const seeded = new Y.Doc();
  seedRichDocument(seeded, [{ text: 'Snapshot' }]);
  await service.save('doc', seeded);
  seeded.destroy();
  const id = (await history.list('doc'))[0].id;
  const runtime = createServer({ authentication: false, port: 0, dataDirectory: directory, persistence, quiet: true, stopOnSignals: false });
  runtime.server.configure({ debounce: 100000, maxDebounce: 100000, unloadImmediately: false });
  await runtime.server.listen();
  cleanup.push(() => runtime.server.destroy());
  let releaseLoad!: () => void;
  let loadingReached!: () => void;
  const loadGate = new Promise<void>((resolve) => { releaseLoad = resolve; });
  const loading = new Promise<void>((resolve) => { loadingReached = resolve; });
  const loadRecord = persistence.loadRecord.bind(persistence);
  let holdLoad = true;
  vi.spyOn(persistence, 'loadRecord').mockImplementation(async (name) => {
    const stored = await loadRecord(name);
    if (holdLoad && runtime.server.documents.has(name)) {
      holdLoad = false;
      loadingReached();
      await loadGate;
    }
    return stored;
  });
  const clients = [];
  for (const userId of ['alice', 'bob']) {
    const document = new Y.Doc();
    const provider = new HocuspocusProvider({
      url: runtime.server.webSocketURL, name: 'doc', document, broadcast: false, quiet: true,
      parameters: { ...contractParameters(CURRENT_CONTRACT), restoreGeneration: '0', userId },
    });
    cleanup.push(() => { provider.destroy(); document.destroy(); });
    if (userId === 'alice') {
      await loading;
      try {
        expect(runtime.server.documents.get('doc')!.isLoading).toBe(true);
        const duringLoad = await fetch(`${runtime.server.httpURL}/api/history/compare?doc=doc&from=${id}&to=live`);
        expect(await duringLoad.json()).toMatchObject({ hasChanges: false, html: '<p>Snapshot</p>' });
      } finally { releaseLoad(); }
    }
    await waitForSynced(provider);
    clients.push({ document, provider });
  }
  const base = `${runtime.server.httpURL}/api/history`;
  const preview = await (await fetch(`${base}/preview?doc=doc&id=${id}`)).json() as { precondition: string };
  firstParagraphText(clients[1].document).insert(8, ' accepted Bob');
  const active = runtime.server.documents.get('doc')!;
  await vi.waitFor(() => expect(firstParagraphText(active).toString()).toContain('accepted Bob'));
  clients[0].provider.disconnect();
  firstParagraphText(clients[0].document).insert(0, 'Offline Alice ');
  const before = Y.encodeStateAsUpdate(active);
  const disk = await persistence.load('doc');
  const versions = await history.list('doc');
  const stores = runtime.metrics.documentsStored;
  const response = await fetch(`${base}/compare?doc=doc&from=${id}&to=live`);
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('no-store');
  const result = await response.json() as HistoryComparison;
  expect(result.html).toContain('accepted Bob');
  expect(result.html).not.toContain('Offline Alice');
  expect(result.liveRevision).toBe(contentHash(active));
  expect(result).not.toHaveProperty('precondition');
  active.getMap('userProfiles').set('bob', 'Bobby');
  const revision = async () => (await (await fetch(`${base}/revision?doc=doc`)).json()) as { revision: string };
  expect((await revision()).revision).toBe(result.liveRevision);
  const beforeFont = Y.encodeStateAsUpdate(active);
  active.getMap('documentSettings').set('fontFamily', 'spectral');
  expect((await revision()).revision).not.toBe(result.liveRevision);
  active.getMap('documentSettings').delete('fontFamily');
  const afterProfile = Y.encodeStateAsUpdate(active);
  for (const [from, to] of [[id, id], ['live', id], [id, 'live']]) {
    expect((await fetch(`${base}/compare?doc=doc&from=${from}&to=${to}`)).ok).toBe(true);
  }
  expect(Y.encodeStateAsUpdate(active)).toEqual(afterProfile);
  expect(beforeFont).not.toEqual(before); // Only the deliberate profile change modified live.
  expect(await persistence.load('doc')).toEqual(disk);
  expect(await history.list('doc')).toEqual(versions);
  expect(runtime.metrics.documentsStored).toBe(stores);
  expect((await fetch(`${base}/compare?doc=doc&from=${id}&to=missing`)).status).toBe(404);
  expect((await fetch(`${base}/compare?doc=doc`)).status).toBe(400);
  vi.spyOn(FileHistoryStore.prototype, 'getUpdate').mockRejectedValueOnce(new Error('disk unavailable'));
  const failed = await fetch(`${base}/compare?doc=doc&from=${id}&to=live`);
  expect(failed.status).toBe(503);
  expect(await failed.json()).toEqual({ error: 'comparison-unavailable' });
  const restored = await fetch(`${base}/restore`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ docName: 'doc', id, contract: CURRENT_CONTRACT, precondition: preview.precondition }),
  });
  expect(restored.status).toBe(409);
  expect(await restored.json()).toMatchObject({ error: 'stale-preview' });
});
