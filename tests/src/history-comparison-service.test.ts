import { yjsHistoryDocuments } from '../../server/src/infrastructure/collaboration/yjsHistoryDocuments';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as Y from 'yjs';
import { afterEach, expect, it, vi } from 'vitest';
import { FileHistoryStore } from '../../server/src/infrastructure/persistence/fileHistoryStore';
import { FileDocumentPersistence } from '../../server/src/infrastructure/persistence/fileDocumentPersistence';
import { VersionHistoryService } from '../../server/src/application/services/versionHistory';
import { contentHash } from '../../server/src/infrastructure/collaboration/historyContent';
import { CURRENT_CONTRACT } from '../../shared/compatibility';
import { firstParagraphText, seedRichDocument } from './crdt-structure';

const cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => { vi.restoreAllMocks(); for (const dispose of cleanup.splice(0).reverse()) await dispose(); });

async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), 'crdt-compare-'));
  cleanup.push(() => rm(directory, { recursive: true, force: true }));
  const persistence = new FileDocumentPersistence(directory);
  const history = new FileHistoryStore(join(directory, 'history'));
  const service = new VersionHistoryService(persistence, history, { documents: yjsHistoryDocuments, newToken: () => crypto.randomUUID() });
  const doc = new Y.Doc();
  cleanup.push(() => doc.destroy());
  await service.load('doc', doc);
  seedRichDocument(doc, [{ text: 'Snapshot' }]);
  doc.getMap('userProfiles').set('alice', 'Alice');
  service.observe('doc', doc, 'alice');
  await service.save('doc', doc);
  const id = (await history.list('doc'))[0].id;
  return { persistence, history, service, doc, id };
}

it('captures accepted unflushed live content atomically without writes or renewing restore approval', async () => {
  const { persistence, history, service, doc, id } = await fixture();
  const selected = await service.preview('doc', id, doc);
  firstParagraphText(doc).insert(8, ' accepted live');
  const writes = vi.spyOn(persistence, 'store');
  const snapshots = vi.spyOn(history, 'record');
  const update = Y.encodeStateAsUpdate(doc);
  const result = await service.compare('doc', id, 'live', () => doc);
  expect(result.html).toContain('Snapshot<ins data-change="added"> accepted live</ins>');
  expect(result.from).toMatchObject({ id, authors: ['Alice'] });
  expect(result.to).toMatchObject({ id: 'live', fontId: 'default' });
  expect(result.liveRevision).toBe(contentHash(doc));
  expect(result.to.timestamp).toBeGreaterThanOrEqual(result.from.timestamp);
  expect(Y.encodeStateAsUpdate(doc)).toEqual(update);
  expect(writes).not.toHaveBeenCalled();
  expect(snapshots).not.toHaveBeenCalled();
  doc.getMap('userProfiles').set('alice', 'Alicia');
  expect((await service.revision('doc', () => doc)).revision).toBe(result.liveRevision);
  doc.getMap('documentSettings').set('fontFamily', 'spectral');
  expect((await service.revision('doc', () => doc)).revision).not.toBe(result.liveRevision);
  expect(result.html).toContain('Snapshot<ins data-change="added"> accepted live</ins>');
  await expect(service.restore('doc', id, doc, 'alice', CURRENT_CONTRACT, selected.precondition)).rejects.toMatchObject({ reason: 'stale-preview' });
});

it('reads unloaded documents, same snapshots, missing sources and disk errors honestly', async () => {
  const { persistence, service, id } = await fixture();
  const result = await service.compare('doc', 'live', id, () => undefined);
  expect(result.hasChanges).toBe(false);
  expect(result.from.id).toBe('live');
  expect((await service.compare('doc', id, id, () => undefined)).liveRevision).toBeNull();
  await expect(service.compare('doc', id, 'missing', () => undefined)).rejects.toMatchObject({ reason: 'snapshot-not-found' });
  await expect(service.compare('doc', 'live', 'live', () => undefined)).rejects.toMatchObject({ reason: 'invalid-sources' });
  vi.spyOn(persistence, 'load').mockRejectedValue(new Error('disk unavailable'));
  await expect(service.compare('doc', id, 'live', () => undefined)).rejects.toThrow('disk unavailable');
});

it('prefers a newly opened live document over disk state read while it was unloaded', async () => {
  const { persistence, service, doc, id } = await fixture();
  let active: Y.Doc | undefined;
  const load = persistence.load.bind(persistence);
  vi.spyOn(persistence, 'load').mockImplementation(async (name) => {
    const update = await load(name);
    firstParagraphText(doc).insert(8, ' opened during read');
    active = doc;
    return update;
  });
  const result = await service.compare('doc', id, 'live', () => active);
  expect(result.html).toContain('opened during read');
  expect(result.liveRevision).toBe(contentHash(doc));
});
