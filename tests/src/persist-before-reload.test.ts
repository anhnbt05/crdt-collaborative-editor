import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { IndexeddbPersistence } from 'y-indexeddb';
import { persistBeforeReload } from '../../client/src/features/editor/infrastructure/persistBeforeReload';

afterEach(() => { vi.restoreAllMocks(); });

describe('protecting drafts before app reload', () => {
  it('commits a full offline snapshot including formatting and document settings before resolving', async () => {
    const name = `reload-guard-${crypto.randomUUID()}`;
    const document = new Y.Doc();
    const persistence = new IndexeddbPersistence(name, document);
    await persistence.whenSynced;
    const paragraph = new Y.XmlElement('paragraph');
    const text = new Y.XmlText();
    paragraph.insert(0, [text]);
    document.getXmlFragment('default').insert(0, [paragraph]);
    text.insert(0, 'Bản nháp offline', { bold: {} });
    document.getMap('documentSettings').set('fontFamily', 'spectral');
    await persistBeforeReload(document, persistence);
    await persistence.destroy();
    const restored = new Y.Doc();
    const restoredPersistence = new IndexeddbPersistence(name, restored);
    await restoredPersistence.whenSynced;
    expect(restored.getXmlFragment('default').toString()).toBe(document.getXmlFragment('default').toString());
    expect(restored.getMap('documentSettings').get('fontFamily')).toBe('spectral');
    await restoredPersistence.clearData();
    restored.destroy();
    document.destroy();
  });

  it('rejects instead of approving reload when local storage cannot be written', async () => {
    const document = new Y.Doc();
    const persistence = new IndexeddbPersistence(`reload-failure-${crypto.randomUUID()}`, document);
    await persistence.whenSynced;
    const database = persistence.db!;
    vi.spyOn(database, 'transaction').mockImplementation(() => { throw new DOMException('Storage unavailable', 'QuotaExceededError'); });
    await expect(persistBeforeReload(document, persistence)).rejects.toThrow('Storage unavailable');
    vi.restoreAllMocks();
    await persistence.clearData();
    document.destroy();
  });

  it('waits for commit and rejects an aborted transaction', async () => {
    const document = new Y.Doc();
    const persistence = new IndexeddbPersistence(`reload-abort-${crypto.randomUUID()}`, document);
    await persistence.whenSynced;
    const database = persistence.db!;
    const transact = database.transaction.bind(database);
    vi.spyOn(database, 'transaction').mockImplementation((...args) => {
      const transaction = transact(...args);
      queueMicrotask(() => transaction.abort());
      return transaction;
    });
    await expect(persistBeforeReload(document, persistence)).rejects.toThrow('Không lưu được bản nháp');
    vi.restoreAllMocks();
    await persistence.clearData();
    document.destroy();
  });
});
