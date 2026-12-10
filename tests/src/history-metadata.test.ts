import { mkdtemp, rm, readdir, readFile, writeFile } from 'node:fs/promises';
import * as io from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as Y from 'yjs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FileHistoryStore } from '../../server/src/infrastructure/persistence/fileHistoryStore';
import { contentHash } from '../../server/src/infrastructure/collaboration/historyContent';
import { seedRichDocument } from './crdt-structure';

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof io>();
  return { ...actual, rename: vi.fn(actual.rename), rm: vi.fn(actual.rm) };
});

let directory: string;
let history: FileHistoryStore;
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'crdt-metadata-'));
  history = new FileHistoryStore(directory);
});
afterEach(async () => { vi.restoreAllMocks(); await rm(directory, { recursive: true, force: true }); });

async function record(text: string, docName = 'doc') {
  const doc = new Y.Doc();
  try {
    seedRichDocument(doc, [{ text }]);
    await history.record({ docName, update: Y.encodeStateAsUpdate(doc), contentHash: contentHash(doc), authorIds: ['alice'] });
    return (await history.list(docName))[0];
  } finally { doc.destroy(); }
}

it('persists independent names and pins without changing snapshot identity or bytes and rejects stale metadata', async () => {
  const original = await record('Snapshot');
  const bytes = await history.getUpdate('doc', original.id);
  const renamed = await history.updateMetadata('doc', original.id, { metadataVersion: 0, name: '  Bản gửi khách 👩🏽‍💻  ' });
  expect(renamed.entry).toEqual({ ...original, name: 'Bản gửi khách 👩🏽‍💻', pinned: false, metadataVersion: 1 });
  await expect(history.updateMetadata('doc', original.id, { metadataVersion: 0, pinned: true }))
    .rejects.toMatchObject({ reason: 'metadata-conflict' });
  const pinned = await history.updateMetadata('doc', original.id, { metadataVersion: 1, pinned: true });
  expect(pinned.entry).toEqual({ ...renamed.entry, pinned: true, metadataVersion: 2 });
  const unpinned = await history.updateMetadata('doc', original.id, { metadataVersion: 2, pinned: false });
  expect(unpinned.entry).toEqual({ ...renamed.entry, metadataVersion: 3 });
  expect(await new FileHistoryStore(directory).list('doc')).toEqual([unpinned.entry]);
  expect(await history.getUpdate('doc', original.id)).toEqual(bytes);
  const cleared = await history.updateMetadata('doc', original.id, { metadataVersion: 3, name: '  ' });
  expect(cleared.entry).toMatchObject({ name: '', pinned: false, metadataVersion: 4 });
});

it('keeps 200 ordinary snapshots plus pinned snapshots and requires confirmation when unpinning would expire one', async () => {
  const original = await record('Old important snapshot');
  await history.updateMetadata('doc', original.id, { metadataVersion: 0, name: 'Old', pinned: true });
  for (let index = 0; index < 199; index += 1) await record(`Version ${index}`);
  const oldBytes = await history.getUpdate('doc', original.id);
  // The extra save makes an unpin that was safe when the user read the list destructive.
  await record('New arrival');
  expect(await history.list('doc')).toHaveLength(201);
  await expect(history.updateMetadata('doc', original.id, { metadataVersion: 1, pinned: false }))
    .rejects.toMatchObject({ reason: 'unpin-confirmation-required' });
  expect(await history.getUpdate('doc', original.id)).toEqual(oldBytes);
  expect((await history.list('doc')).at(-1)).toMatchObject({ id: original.id, pinned: true, metadataVersion: 1 });
  const result = await history.updateMetadata('doc', original.id, { metadataVersion: 1, pinned: false, confirmRemoval: true });
  expect(result.entry).toBeNull();
  expect(await history.getUpdate('doc', original.id)).toBeUndefined();
  expect(await history.list('doc')).toHaveLength(200);
  expect((await readdir(join(directory, createHash('sha256').update('doc').digest('hex')))).filter((file) => file.endsWith('.yjs'))).toHaveLength(200);
});

it('validates Unicode names, permits duplicates and reads legacy metadata defaults', async () => {
  const first = await record('First');
  const second = await record('Second');
  for (const input of [{ name: 5 }, { name: 'a\nb' }, { name: '👩'.repeat(81) }, { pinned: 'true' }, { name: 'X', metadataVersion: -1 }, { name: 'X', metadataVersion: '0' }, { name: 'X', metadataVersion: undefined }]) {
    await expect(history.updateMetadata('doc', first.id, { metadataVersion: 0, ...input })).rejects.toMatchObject({ reason: 'invalid-metadata' });
  }
  const name = '👩'.repeat(80);
  expect((await history.updateMetadata('doc', first.id, { metadataVersion: 0, name })).entry?.name).toBe(name);
  expect((await history.updateMetadata('doc', second.id, { metadataVersion: 0, name })).entry?.name).toBe(name);
  const indexPath = join(directory, createHash('sha256').update('doc').digest('hex'), 'index.json');
  const legacy = JSON.parse(await readFile(indexPath, 'utf8')).map(({ name: _name, pinned: _pinned, metadataVersion: _version, ...entry }: Record<string, unknown>) => entry);
  await writeFile(indexPath, JSON.stringify(legacy));
  expect((await new FileHistoryStore(directory).list('doc'))[0]).toMatchObject({ name: '', pinned: false, metadataVersion: 0 });
  expect((await history.updateMetadata('doc', second.id, { metadataVersion: 0, pinned: true })).entry?.pinned).toBe(true);
  await expect(history.updateMetadata('other', first.id, { metadataVersion: 0, name: 'X' })).rejects.toMatchObject({ reason: 'snapshot-not-found' });
});

it('preserves committed state on write failure and reports cleanup failure after a destructive unpin honestly', async () => {
  const original = await record('Important');
  const bytes = await history.getUpdate('doc', original.id);
  vi.mocked(io.rename).mockRejectedValueOnce(new Error('disk unavailable'));
  await expect(history.updateMetadata('doc', original.id, { metadataVersion: 0, pinned: true })).rejects.toThrow('disk unavailable');
  expect((await history.list('doc'))[0]).toEqual(original);
  expect(await history.getUpdate('doc', original.id)).toEqual(bytes);
  await history.updateMetadata('doc', original.id, { metadataVersion: 0, pinned: true });
  for (let index = 0; index < 200; index += 1) await record(`Version ${index}`);
  const realRm = (await vi.importActual<typeof io>('node:fs/promises')).rm;
  vi.mocked(io.rm).mockImplementation(async (path, options) => {
    if (String(path).endsWith(`${original.id}.yjs`)) throw new Error('cleanup denied');
    await realRm(path, options);
  });
  expect(await history.updateMetadata('doc', original.id, { metadataVersion: 1, pinned: false, confirmRemoval: true }))
    .toEqual({ entry: null, cleanupFailed: true });
  expect(await new FileHistoryStore(directory).getUpdate('doc', original.id)).toBeUndefined();
  await expect(history.updateMetadata('doc', original.id, { metadataVersion: 1, pinned: false, confirmRemoval: true }))
    .rejects.toMatchObject({ reason: 'snapshot-not-found' });
});

it('retains 220 snapshots at full quotas, serializes saves with metadata and never resurrects an expired snapshot', async () => {
  const pins: string[] = [];
  for (let index = 0; index < 20; index += 1) {
    const entry = await record(`Pinned ${index}`);
    pins.push(entry.id);
    await history.updateMetadata('doc', entry.id, { metadataVersion: 0, pinned: true });
  }
  const oldest = await record('Oldest ordinary');
  for (let index = 0; index < 199; index += 1) await record(`Ordinary ${index}`);
  await Promise.all([
    record('Arrival'),
    history.updateMetadata('doc', pins[0], { metadataVersion: 1, name: 'Protected' }),
  ]);
  const entries = await new FileHistoryStore(directory).list('doc');
  expect(entries).toHaveLength(220);
  expect(entries.filter((entry) => entry.pinned)).toHaveLength(20);
  for (const id of pins) expect(await history.getUpdate('doc', id)).toBeDefined();
  expect(entries.find((entry) => entry.id === pins[0])).toMatchObject({ pinned: true, name: 'Protected' });
  await expect(history.updateMetadata('doc', oldest.id, { metadataVersion: 0, pinned: true })).rejects.toMatchObject({ reason: 'snapshot-not-found' });
  expect((await readdir(join(directory, createHash('sha256').update('doc').digest('hex')))).filter((file) => file.endsWith('.yjs'))).toHaveLength(220);
});

it('allows only one winner for the last pin slot and keeps quotas isolated by document', async () => {
  const entries = [];
  for (let index = 0; index < 21; index += 1) entries.push(await record(`Candidate ${index}`));
  for (const entry of entries.slice(0, 19)) await history.updateMetadata('doc', entry.id, { metadataVersion: 0, pinned: true });
  const results = await Promise.allSettled(entries.slice(19).map((entry) =>
    history.updateMetadata('doc', entry.id, { metadataVersion: 0, pinned: true }),
  ));
  expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  expect(results.find((result) => result.status === 'rejected')).toMatchObject({ reason: { reason: 'pin-limit-reached' } });
  expect((await history.list('doc')).filter((entry) => entry.pinned)).toHaveLength(20);
  const other = await record('Other document', 'other');
  expect((await history.updateMetadata('other', other.id, { metadataVersion: 0, pinned: true })).entry?.pinned).toBe(true);
});
