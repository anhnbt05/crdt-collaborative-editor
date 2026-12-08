import { mkdtemp, rm } from 'node:fs/promises';
import * as io from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { createServer } from '../../server/src/createServer';
import { CURRENT_CONTRACT, contractParameters } from '../../shared/compatibility';
import { firstParagraph, firstParagraphText, seedRichDocument } from './crdt-structure';
import { waitForSynced } from './benchmarks/runtime';
import { FileDocumentPersistence } from '../../server/src/persistence';

vi.mock('node:fs/promises', async (original) => {
  const actual = await original<typeof import('node:fs/promises')>();
  return { ...actual, rename: vi.fn(actual.rename) };
});

const cleanup: Array<() => Promise<unknown> | void> = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const close of cleanup.reverse()) await close();
  cleanup.length = 0;
});

async function fixture(authenticated = false) {
  const directory = await mkdtemp(join(tmpdir(), 'crdt-restore-safety-'));
  cleanup.push(() => rm(directory, { recursive: true, force: true }));
  const owner = { issuer: 'https://issuer.test', subject: 'owner' };
  const auth = authenticated ? { required: true, identityResolver: () => owner } : { required: false };
  const runtime = createServer({ auth, port: 0, dataDirectory: directory, quiet: true, stopOnSignals: false });
  if (authenticated) await runtime.access.createDocument('document', owner);
  runtime.server.configure({ debounce: 20, maxDebounce: 50, unloadImmediately: false });
  await runtime.server.listen();
  cleanup.push(() => runtime.server.destroy());
  const document = new Y.Doc();
  cleanup.push(() => document.destroy());
  const provider = new HocuspocusProvider({
    url: runtime.server.webSocketURL, name: 'document', document,
    parameters: { ...contractParameters(CURRENT_CONTRACT), restoreGeneration: '0' },
    broadcast: false, quiet: true, preserveConnection: false,
  });
  cleanup.push(async () => { provider.destroy(); await new Promise((resolve) => setTimeout(resolve, 20)); });
  await waitForSynced(provider);
  seedRichDocument(document, [{ text: 'original' }]);
  let id = '';
  await vi.waitFor(async () => {
    const entries = await (await fetch(`${runtime.server.httpURL}/api/history?doc=document`)).json() as Array<{ id: string }>;
    expect(entries.length).toBeGreaterThan(0);
    id = entries[0].id;
  });
  const preview = async () => (await (await fetch(`${runtime.server.httpURL}/api/history/preview?doc=document&id=${id}`)).json()) as {
    found: boolean; precondition: string;
  };
  const restore = (precondition?: string) => fetch(`${runtime.server.httpURL}/api/history/restore`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ docName: 'document', id, contract: CURRENT_CONTRACT, precondition }),
  });
  return { ...runtime, directory, document, provider, preview, restore, id };
}

it('rejects a restore based on a preview made before a collaborator edited the live document', async () => {
  const { server, document, preview, restore } = await fixture();
  const selected = await preview();
  expect(selected.found).toBe(true);
  expect(typeof selected.precondition).toBe('string');
  firstParagraphText(document).insert(8, ' collaborator edit');
  await vi.waitFor(() => expect(firstParagraphText(server.documents.get('document')!).toString()).toContain('collaborator edit'));
  const response = await restore(selected.precondition);
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ applied: false, error: 'stale-preview' });
  expect(firstParagraphText(server.documents.get('document')!).toString()).toBe('original collaborator edit');
});

it.each(['deletion', 'font', 'formatting'])('detects a %s-only change after preview', async (change) => {
  const { server, document, preview, restore } = await fixture();
  const selected = await preview();
  if (change === 'deletion') firstParagraphText(document).delete(0, 1);
  if (change === 'font') document.getMap('documentSettings').set('fontFamily', 'spectral');
  if (change === 'formatting') firstParagraph(document).setAttribute('textAlign', 'center');
  await vi.waitFor(() => expect(server.documents.get('document')!.getXmlFragment('default').toString() +
    JSON.stringify(server.documents.get('document')!.getMap('documentSettings').toJSON())).toBe(
    document.getXmlFragment('default').toString() + JSON.stringify(document.getMap('documentSettings').toJSON())));
  expect((await restore(selected.precondition)).status).toBe(409);
});

it('accepts only one competing restore, even when the destination is identical, and records its marker', async () => {
  const { directory, server, preview, restore } = await fixture();
  const selected = await preview();
  server.documents.get('document')!.getMap('userProfiles').set('alice', 'renamed');
  const results = await Promise.all([restore(selected.precondition), restore(selected.precondition)]);
  expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
  expect((await new FileDocumentPersistence(directory).loadRecord('document'))?.restoreGeneration).toBe(1);
  const history = await (await fetch(`${server.httpURL}/api/history?doc=document`)).json() as Array<{ kind: string }>;
  expect(history[0].kind).toBe('restore');
});

it('invalidates the preview after a synchronous edit and undo even when visible content is unchanged', async () => {
  const { server, preview, restore } = await fixture();
  const selected = await preview();
  const text = firstParagraphText(server.documents.get('document')!);
  text.insert(0, 'temporary');
  text.delete(0, 9);
  expect(text.toString()).toBe('original');
  expect((await restore(selected.precondition)).status).toBe(409);
});

it('does not merge an update arriving while the new generation is being committed', async () => {
  const { directory, document, provider, preview, restore } = await fixture();
  const selected = await preview();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let reached!: () => void;
  const writing = new Promise<void>((resolve) => { reached = resolve; });
  const { rename } = await vi.importActual<typeof io>('node:fs/promises');
  vi.spyOn(io, 'rename').mockImplementation(async (from, to) => {
    if (String(to).endsWith('.yjs') && (await io.readFile(from, 'utf8')).includes('"restoreGeneration":1')) {
      reached(); await gate;
    }
    return rename(from, to);
  });
  const closed = new Promise<number>((resolve) => provider.on('close', ({ event }: { event: { code: number } }) => resolve(event.code)));
  const pending = restore(selected.precondition);
  try {
    await writing;
    firstParagraphText(document).insert(8, ' pending during commit');
  } finally { release(); }
  expect((await pending).status).toBe(200);
  expect(await closed).toBe(4410);
  expect(firstParagraphText(document).toString()).toContain('pending during commit');
  const persisted = new Y.Doc();
  Y.applyUpdate(persisted, (await new FileDocumentPersistence(directory).load('document'))!);
  expect(firstParagraphText(persisted).toString()).toBe('original');
  persisted.destroy();
});

it('rejects an edit whose permission lookup overlaps a completed restore', async () => {
  const { access, directory, server, document, preview, restore } = await fixture(true);
  const live = server.documents.get('document')!;
  const selected = await preview();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let reached!: () => void;
  const checking = new Promise<void>((resolve) => { reached = resolve; });
  const roleFor = access.roleFor.bind(access);
  vi.spyOn(access, 'roleFor').mockImplementationOnce(async (name, identity) => {
    const role = await roleFor(name, identity);
    reached();
    await gate;
    return role;
  });
  firstParagraphText(document).insert(8, ' delayed edit');
  try {
    await checking;
    expect((await restore(selected.precondition)).status).toBe(200);
  } finally { release(); }
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(firstParagraphText(live).toString()).toBe('original');
  const persisted = new Y.Doc();
  try {
    Y.applyUpdate(persisted, (await new FileDocumentPersistence(directory).load('document'))!);
    expect(firstParagraphText(persisted).toString()).toBe('original');
  } finally { persisted.destroy(); }
});

it('reports a committed restore honestly if recording its history marker fails', async () => {
  const { directory, preview, restore } = await fixture();
  const selected = await preview();
  const { rename } = await vi.importActual<typeof io>('node:fs/promises');
  vi.spyOn(io, 'rename').mockImplementation(async (from, to) => {
    if (String(to).endsWith('index.json') && (await io.readFile(from, 'utf8')).includes('"kind":"restore"')) throw new Error('Test: history unavailable');
    return rename(from, to);
  });
  const result = await restore(selected.precondition);
  expect(result.status).toBe(503);
  expect(await result.json()).toMatchObject({ applied: true, error: 'restore-applied-history-unavailable' });
  expect((await new FileDocumentPersistence(directory).loadRecord('document'))?.restoreGeneration).toBe(1);
});

it.each([undefined, null, 4, '', 'wrong-document-token'])('rejects an invalid API precondition %j without mutation', async (precondition) => {
  const { server, preview, id } = await fixture();
  await preview();
  const before = server.documents.get('document')!.getXmlFragment('default').toString();
  const response = await fetch(`${server.httpURL}/api/history/restore`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ docName: 'document', id, contract: CURRENT_CONTRACT, precondition }),
  });
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ applied: false });
  expect(server.documents.get('document')!.getXmlFragment('default').toString()).toBe(before);
});

it('rechecks edits received while the exact pre-restore backup is being written', async () => {
  const { server, document, preview, restore } = await fixture();
  server.configure({ debounce: 100000, maxDebounce: 100000 });
  firstParagraphText(server.documents.get('document')!).insert(8, ' before preview');
  await vi.waitFor(() => expect(firstParagraphText(document).toString()).toContain('before preview'));
  const selected = await preview();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let reached!: () => void;
  const writing = new Promise<void>((resolve) => { reached = resolve; });
  const { rename } = await vi.importActual<typeof io>('node:fs/promises');
  vi.spyOn(io, 'rename').mockImplementation(async (from, to) => {
    if (String(to).endsWith('index.json')) { reached(); await gate; }
    return rename(from, to);
  });
  const pending = restore(selected.precondition);
  try {
    await writing;
    firstParagraphText(document).insert(0, 'during backup ');
    await vi.waitFor(() => expect(firstParagraphText(server.documents.get('document')!).toString()).toContain('during backup'));
  } finally { release(); }
  expect((await pending).status).toBe(409);
  expect(firstParagraphText(server.documents.get('document')!).toString()).toContain('during backup');
});

it('keeps live state and generation unchanged when persisting a restore fails', async () => {
  const { server, directory, preview, restore } = await fixture();
  const selected = await preview();
  const { rename } = await vi.importActual<typeof io>('node:fs/promises');
  vi.spyOn(io, 'rename').mockImplementation(async (from, to) => {
    if (String(to).endsWith('.yjs') && (await io.readFile(from, 'utf8')).includes('"restoreGeneration":1')) throw new Error('Test: disk unavailable');
    return rename(from, to);
  });
  const result = await restore(selected.precondition);
  expect(result.status).toBe(503);
  expect(await result.json()).toMatchObject({ applied: false, error: 'restore-save-failed' });
  vi.restoreAllMocks();
  expect(firstParagraphText(server.documents.get('document')!).toString()).toBe('original');
  expect((await new FileDocumentPersistence(directory).loadRecord('document'))?.restoreGeneration).toBe(0);
});

it('validates preconditions for an unloaded document and can restore it through the API', async () => {
  const { server, directory, provider, id } = await fixture();
  provider.destroy();
  await server.destroy();
  const restarted = createServer({ auth: { required: false }, port: 0, dataDirectory: directory, quiet: true, stopOnSignals: false });
  await restarted.server.listen();
  cleanup.push(() => restarted.server.destroy());
  const base = restarted.server.httpURL;
  const selected = await (await fetch(`${base}/api/history/preview?doc=document&id=${id}`)).json() as { precondition: string };
  expect(restarted.server.documents.has('document')).toBe(false);
  for (const precondition of [undefined, 'wrong']) {
    const response = await fetch(`${base}/api/history/restore`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ docName: 'document', id, contract: CURRENT_CONTRACT, precondition }),
    });
    expect(response.status).toBe(409);
    expect((await new FileDocumentPersistence(directory).loadRecord('document'))?.restoreGeneration).toBe(0);
  }
  const response = await fetch(`${base}/api/history/restore`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ docName: 'document', id, contract: CURRENT_CONTRACT, precondition: selected.precondition }),
  });
  expect(response.status).toBe(200);
  expect((await new FileDocumentPersistence(directory).loadRecord('document'))?.restoreGeneration).toBe(1);
});

it('rejects a pre-restore offline replica before it can sync after a server restart', async () => {
  const { server, directory, document, provider, preview, restore } = await fixture();
  provider.disconnect();
  firstParagraphText(document).insert(8, ' offline draft');
  const selected = await preview();
  const response = await restore(selected.precondition);
  expect(response.ok).toBe(true);
  await server.destroy();
  const restarted = createServer({ auth: { required: false }, port: 0, dataDirectory: directory, quiet: true, stopOnSignals: false });
  restarted.server.configure({ unloadImmediately: false });
  await restarted.server.listen();
  cleanup.push(() => restarted.server.destroy());
  const old = new HocuspocusProvider({
    url: restarted.server.webSocketURL, name: 'document', document,
    parameters: { ...contractParameters(CURRENT_CONTRACT), restoreGeneration: '0' },
    broadcast: false, quiet: true, preserveConnection: false, connect: false,
  });
  cleanup.push(async () => { old.destroy(); await new Promise((resolve) => setTimeout(resolve, 20)); });
  const outcome = new Promise<number | 'synced'>((resolve) => {
    old.on('close', ({ event }: { event: { code: number } }) => resolve(event.code));
    old.on('synced', ({ state }: { state: boolean }) => { if (state) resolve('synced'); });
  });
  void old.connect();
  expect(await outcome).toBe(4410);
  expect(firstParagraphText(document).toString()).toContain('offline draft');
  expect(restarted.server.documents.has('document')).toBe(false);
});
