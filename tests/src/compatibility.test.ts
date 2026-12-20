import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HocuspocusProvider } from '@hocuspocus/provider';
import * as Y from 'yjs';
import { createServer } from '../../server/src/bootstrap/createServer';
import { FileDocumentPersistence } from '../../server/src/infrastructure/persistence/fileDocumentPersistence';
import { waitForSynced } from './benchmarks/runtime';
import { FileHistoryStore } from '../../server/src/infrastructure/persistence/fileHistoryStore';
import { contentHash } from '../../server/src/infrastructure/collaboration/historyContent';
import { firstParagraphText, normalizedRichDocument, seedRichDocument } from './crdt-structure';
import { BASELINE_CONTRACT, CURRENT_CONTRACT, contractParameters } from '../../shared/compatibility';
import { DocumentContracts } from '../../server/src/infrastructure/persistence/documentContracts';

const currentParameters = { ...contractParameters(CURRENT_CONTRACT), restoreGeneration: '0' };

describe('collaboration compatibility at the server boundary', () => {
  const cleanup: Array<() => Promise<unknown> | void> = [];
  afterEach(async () => {
    for (const close of cleanup.reverse()) await close();
    cleanup.length = 0;
  });

  async function start() {
    const directory = await mkdtemp(join(tmpdir(), 'crdt-compatibility-'));
    cleanup.push(() => rm(directory, { recursive: true, force: true }));
    const runtime = createServer({ authentication: false, port: 0, quiet: true, stopOnSignals: false, dataDirectory: directory });
    runtime.server.configure({ unloadImmediately: false });
    await runtime.server.listen();
    cleanup.push(() => runtime.server.destroy());
    return { ...runtime, directory };
  }

  function client(url: string, name: string, parameters: Record<string, string>, document = new Y.Doc()) {
    cleanup.push(() => document.destroy());
    const provider = new HocuspocusProvider({
      url, name, parameters, document, broadcast: false, quiet: true, preserveConnection: false, connect: false,
    });
    cleanup.push(async () => {
      provider.destroy();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    return provider;
  }

  it.each<Record<string, string>>([
    { protocolVersion: '1', schemaVersion: '2' },
    { protocolVersion: '3', schemaVersion: '1' },
    { protocolVersion: '1', schemaVersion: '1' },
    { protocolVersion: '2', schemaVersion: '1' },
    { protocolVersion: '1', schemaVersion: '1.0' },
    { protocolVersion: 'NaN', schemaVersion: '1' },
    { protocolVersion: '1' },
  ])('rejects unsupported or malformed metadata %j without loading content', async (parameters) => {
    const { server } = await start();
    const provider = client(server.webSocketURL, 'rejected', parameters);
    const closed = new Promise<number>((resolve) => provider.on('close', ({ event }: { event: { code: number } }) => resolve(event.code)));
    void provider.connect();
    expect(await closed).toBe(4409);
    expect(server.documents.has('rejected')).toBe(false);
  });

  it('converges across compatible builds without losing formatting or letting CRDT metadata change the contract', async () => {
    const { server, contracts } = await start();
    const parameters = currentParameters;
    const a = client(server.webSocketURL, 'different-builds', { ...parameters, buildId: 'old-build' });
    const b = client(server.webSocketURL, 'different-builds', { ...parameters, buildId: 'new-build' });
    void a.connect();
    void b.connect();
    await Promise.all([waitForSynced(a), waitForSynced(b)]);
    seedRichDocument(a.document, [{ text: 'shared', marks: { bold: true } }]);
    a.document.getMap('documentSettings').set('fontFamily', 'spectral');
    a.document.getMap('compatibility').set('schemaVersion', 99);
    await vi.waitFor(() => expect(normalizedRichDocument(b.document)).toBe(normalizedRichDocument(a.document)));
    firstParagraphText(b.document).insert(6, ' edited');
    await vi.waitFor(() => expect(firstParagraphText(a.document).toString()).toBe('<bold>shared edited</bold>'));
    expect(contracts.get('different-builds')).toEqual(CURRENT_CONTRACT);
    expect(b.document.getMap('documentSettings').get('fontFamily')).toBe('spectral');
  });

  it.each([undefined, 'unknown', '-1', '1', '0.0'])('rejects missing, invalid or wrong restore generation %s before loading content', async (restoreGeneration) => {
    const { server } = await start();
    const parameters = contractParameters(CURRENT_CONTRACT);
    if (restoreGeneration !== undefined) parameters.restoreGeneration = restoreGeneration;
    const provider = client(server.webSocketURL, 'wrong-generation', parameters);
    const closed = new Promise<number>((resolve) => provider.on('close', ({ event }: { event: { code: number } }) => resolve(event.code)));
    void provider.connect();
    expect(await closed).toBe(4410);
    expect(server.documents.has('wrong-generation')).toBe(false);
  });

  it('rejects a legacy client before its initial offline state can change the shared document', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'crdt-compatibility-'));
    cleanup.push(() => rm(directory, { recursive: true, force: true }));
    const persistence = new FileDocumentPersistence(directory);
    const original = new Y.Doc();
    original.getText('content').insert(0, 'shared content');
    await persistence.store('document', Y.encodeStateAsUpdate(original));
    cleanup.push(() => original.destroy());
    const { server } = createServer({ authentication: false, port: 0, quiet: true, stopOnSignals: false, persistence, dataDirectory: directory });
    await server.listen();
    cleanup.push(() => server.destroy());
    const legacy = new Y.Doc();
    legacy.getText('content').insert(0, 'unsupported offline edit');
    cleanup.push(() => legacy.destroy());
    const provider = new HocuspocusProvider({
      url: server.webSocketURL, name: 'document', document: legacy,
      broadcast: false, quiet: true, preserveConnection: false, connect: false,
    });
    cleanup.push(() => provider.destroy());
    const result = new Promise<number | 'synced'>((resolve) => {
      provider.on('close', ({ event }: { event: { code: number } }) => resolve(event.code));
      provider.on('synced', ({ state }: { state: boolean }) => { if (state) resolve('synced'); });
    });
    void provider.connect();
    expect(await result).toBe(4409);
    const observer = new Y.Doc();
    Y.applyUpdate(observer, (await persistence.load('document'))!);
    expect(observer.getText('content').toString()).toBe('shared content');
    observer.destroy();
  });

  it('opens raw legacy data at generation zero and restores schema-one historical snapshots with protocol two', async () => {
    const { server, directory, contracts } = await start();
    const original = new Y.Doc();
    seedRichDocument(original, [{ text: 'legacy content', marks: { bold: true } }]);
    const update = Y.encodeStateAsUpdate(original);
    await new FileDocumentPersistence(directory).store('legacy-data', update);
    new DocumentContracts(directory).set('legacy-data', BASELINE_CONTRACT);
    const history = new FileHistoryStore(join(directory, 'history'));
    await history.record({ docName: 'legacy-data', update, contentHash: contentHash(original),
      authorIds: [], contract: BASELINE_CONTRACT });
    original.destroy();
    const provider = client(server.webSocketURL, 'legacy-data', currentParameters);
    void provider.connect();
    await waitForSynced(provider);
    expect(firstParagraphText(provider.document).toString()).toContain('legacy content');
    expect(contracts.get('legacy-data')).toEqual(CURRENT_CONTRACT);
    const { id } = (await history.list('legacy-data'))[0];
    const selected = await (await fetch(`${server.httpURL}/api/history/preview?doc=legacy-data&id=${id}`)).json() as { precondition: string };
    const response = await fetch(`${server.httpURL}/api/history/restore`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ docName: 'legacy-data', id, contract: CURRENT_CONTRACT, precondition: selected.precondition }),
    });
    expect(response.status).toBe(200);
    expect((await new FileDocumentPersistence(directory).loadRecord('legacy-data'))?.restoreGeneration).toBe(1);
  });

  it('blocks an already connected client before the next update when the document contract changes', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'crdt-compatibility-'));
    cleanup.push(() => rm(directory, { recursive: true, force: true }));
    const runtime = createServer({ authentication: false, port: 0, quiet: true, stopOnSignals: false, dataDirectory: directory });
    await runtime.server.listen();
    cleanup.push(() => runtime.server.destroy());
    const document = new Y.Doc();
    cleanup.push(() => document.destroy());
    const provider = new HocuspocusProvider({
      url: runtime.server.webSocketURL, name: 'live-contract', document,
      parameters: currentParameters,
      broadcast: false, quiet: true, preserveConnection: false,
    });
    cleanup.push(() => provider.destroy());
    await waitForSynced(provider);
    document.getText('content').insert(0, 'accepted');
    await vi.waitFor(() => expect(runtime.server.documents.get('live-contract')?.getText('content').toString()).toBe('accepted'));
    const closed = new Promise<number>((resolve) => {
      provider.on('close', ({ event }: { event: { code: number } }) => resolve(event.code));
    });
    runtime.contracts.set('live-contract', { protocolVersion: 1, schemaVersion: 2 });
    document.getText('content').insert(8, ' must be rejected');
    expect(await closed).toBe(4409);
    expect(runtime.server.documents.get('live-contract')?.getText('content').toString()).toBe('accepted');
  });

  it('rejects restore without metadata, even when the document is not loaded', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'crdt-compatibility-'));
    cleanup.push(() => rm(directory, { recursive: true, force: true }));
    const { server } = createServer({ authentication: false, port: 0, quiet: true, stopOnSignals: false, dataDirectory: directory });
    await server.listen();
    cleanup.push(() => server.destroy());
    const response = await fetch(`${server.httpURL}/api/history/restore`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ docName: 'unloaded', id: 'snapshot' }),
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ ok: false, error: 'missing-or-invalid-contract' });
  });

  it('keeps contract changes across a server restart and rejects an old client reconnecting with offline edits', async () => {
    const { server, contracts, directory } = await start();
    const provider = client(server.webSocketURL, 'reconnect', currentParameters);
    void provider.connect();
    await waitForSynced(provider);
    provider.disconnect();
    provider.document.getText('content').insert(0, 'offline edit');
    contracts.set('reconnect', { protocolVersion: 1, schemaVersion: 2 });
    await server.destroy();
    const next = createServer({ authentication: false, port: 0, quiet: true, stopOnSignals: false, dataDirectory: directory });
    await next.server.listen();
    cleanup.push(() => next.server.destroy());
    expect(next.contracts.get('reconnect')).toEqual({ protocolVersion: 1, schemaVersion: 2 });
    const old = client(next.server.webSocketURL, 'reconnect', currentParameters, provider.document);
    const closed = new Promise<number>((resolve) => old.on('close', ({ event }: { event: { code: number } }) => resolve(event.code)));
    void old.connect();
    expect(await closed).toBe(4409);
    expect(old.document.getText('content').toString()).toBe('offline edit');
    expect(next.server.documents.has('reconnect')).toBe(false);
  });

  it.each([false, true])('rejects an incompatible restore snapshot before changing content (loaded=%s)', async (loaded) => {
    const { server, directory } = await start();
    const document = new Y.Doc();
    seedRichDocument(document, [{ text: 'future content' }]);
    const history = new FileHistoryStore(join(directory, 'history'));
    await history.record({ docName: 'restore', update: Y.encodeStateAsUpdate(document), contentHash: contentHash(document),
      authorIds: [], contract: { protocolVersion: 1, schemaVersion: 2 } });
    document.destroy();
    const id = (await history.list('restore'))[0].id;
    let provider: HocuspocusProvider | undefined;
    if (loaded) {
      provider = client(server.webSocketURL, 'restore', currentParameters);
      void provider.connect();
      await waitForSynced(provider);
      seedRichDocument(provider.document, [{ text: 'keep current' }]);
      await vi.waitFor(() => expect(server.documents.get('restore')?.getXmlFragment('default').toString()).toContain('keep current'));
    }
    const response = await fetch(`${server.httpURL}/api/history/restore`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ docName: 'restore', id, contract: CURRENT_CONTRACT, precondition: 'valid-but-wrong-snapshot-contract' }),
    });
    expect(response.status).toBe(409);
    if (provider) expect(firstParagraphText(provider.document).toString()).toBe('keep current');
    else expect(server.documents.get('restore')?.getXmlFragment('default').length ?? 0).toBe(0);
  });
});
