import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { IndexeddbPersistence } from 'y-indexeddb';
import * as Y from 'yjs';
import { normalizedRichDocument, seedRichDocument } from './crdt-structure';

function waitForSynced(persistence: IndexeddbPersistence): Promise<void> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('IndexedDB sync timed out')), 5000);
    persistence.once('synced', () => {
      clearTimeout(timeout);
      resolve();
    });
  });
}

describe('y-indexeddb real persistence', () => {
  it('hydrates a Y.XmlFragment with content and marks after a reload', async () => {
    const name = `crdt-persistence-${Date.now()}-${Math.random()}`;
    const firstDoc = new Y.Doc();
    const firstPersistence = new IndexeddbPersistence(name, firstDoc);
    await waitForSynced(firstPersistence);
    seedRichDocument(firstDoc, [
      { text: 'offline bold', marks: { bold: true } },
      { text: 'offline italic', marks: { italic: true } },
    ]);
    await new Promise((resolve) => setTimeout(resolve, 25));
    const expected = normalizedRichDocument(firstDoc);
    firstPersistence.destroy();
    firstDoc.destroy();

    const reloadedDoc = new Y.Doc();
    const reloadedPersistence = new IndexeddbPersistence(name, reloadedDoc);
    await waitForSynced(reloadedPersistence);
    expect(normalizedRichDocument(reloadedDoc)).toBe(expected);

    reloadedPersistence.destroy();
    reloadedDoc.destroy();
    await new Promise<void>((resolve) => {
      const request = indexedDB.deleteDatabase(name);
      request.onsuccess = () => resolve();
      request.onerror = () => resolve();
      request.onblocked = () => resolve();
    });
  });
});

