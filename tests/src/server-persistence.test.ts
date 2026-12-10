import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { FileDocumentPersistence } from '../../server/src/infrastructure/persistence/fileDocumentPersistence';
import { restoreEditorContent } from '../../server/src/infrastructure/collaboration/restore';
import { firstParagraphText, normalizedRichDocument, seedRichDocument } from './crdt-structure';

describe('server persistence and history restoration', () => {
  it('survives a fresh persistence instance and keeps document names inside the store', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'crdt-store-'));
    try {
      const document = new Y.Doc();
      seedRichDocument(document, [{ text: 'persisted', marks: { bold: true } }]);
      const name = '../unsafe/document';
      await new FileDocumentPersistence(directory).store(name, Y.encodeStateAsUpdate(document));
      const saved = await new FileDocumentPersistence(directory).load(name);
      expect(saved).toBeDefined();
      const restored = new Y.Doc();
      Y.applyUpdate(restored, saved!);
      expect(normalizedRichDocument(restored)).toBe(normalizedRichDocument(document));
      expect((await new FileDocumentPersistence(directory).loadRecord(name))?.restoreGeneration).toBe(0);
      await new FileDocumentPersistence(directory).store(name, saved!, 7);
      const record = await new FileDocumentPersistence(directory).loadRecord(name);
      expect(record?.restoreGeneration).toBe(7);
      expect(record?.update).toEqual(saved);
      restored.destroy();
      document.destroy();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('serializes concurrent saves so the latest state survives restart', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'crdt-store-'));
    try {
      const persistence = new FileDocumentPersistence(directory);
      const doc = new Y.Doc();
      seedRichDocument(doc, [{ text: 'first' }]);
      const first = persistence.store('same-document', Y.encodeStateAsUpdate(doc));
      firstParagraphText(doc).insert(5, ' second');
      const second = persistence.store('same-document', Y.encodeStateAsUpdate(doc));
      await Promise.all([first, second]);
      const loaded = new Y.Doc();
      Y.applyUpdate(loaded, (await new FileDocumentPersistence(directory).load('same-document'))!);
      expect(normalizedRichDocument(loaded)).toBe(normalizedRichDocument(doc));
      loaded.destroy();
      doc.destroy();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('replaces newer text and formatting and broadcasts a normal CRDT update', () => {
    const live = new Y.Doc();
    const replica = new Y.Doc();
    seedRichDocument(live, [{ text: 'old', marks: { bold: true } }]);
    const oldSnapshot = Y.encodeStateAsUpdate(live);
    Y.applyUpdate(replica, oldSnapshot);
    firstParagraphText(live).insert(3, ' newer');
    firstParagraphText(live).format(0, 3, { bold: false });
    Y.applyUpdate(replica, Y.encodeStateAsUpdate(live));

    restoreEditorContent(live, oldSnapshot);
    Y.applyUpdate(replica, Y.encodeStateAsUpdate(live));
    const expected = new Y.Doc();
    Y.applyUpdate(expected, oldSnapshot);
    expect(normalizedRichDocument(live)).toBe(normalizedRichDocument(expected));
    expect(normalizedRichDocument(replica)).toBe(normalizedRichDocument(expected));
    live.destroy();
    replica.destroy();
    expected.destroy();
  });
});
