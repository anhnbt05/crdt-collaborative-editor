import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { FileHistoryStore, MAX_SNAPSHOTS } from '../../server/src/history';
import { authorNames, contentHash, renderHistoryPreview } from '../../server/src/historyContent';
import { FileDocumentPersistence } from '../../server/src/persistence';
import { VersionHistoryService } from '../../server/src/versionHistory';
import { firstParagraph, firstParagraphText, seedRichDocument } from './crdt-structure';
import { CURRENT_CONTRACT } from '../../shared/compatibility';

describe('version history', () => {
  let directory: string;
  let history: FileHistoryStore;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'crdt-history-'));
    history = new FileHistoryStore(directory);
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('persists versions across store instances and suppresses identical content', async () => {
    const doc = new Y.Doc();
    seedRichDocument(doc, [{ text: 'first' }]);
    const snapshot = Y.encodeStateAsUpdate(doc);
    const hash = contentHash(doc);
    expect(await history.record({ docName: 'doc-a', update: snapshot, contentHash: hash, authorIds: ['alice'] })).toBe(true);

    doc.getMap('userProfiles').set('alice', 'Alice');
    expect(await history.record({ docName: 'doc-a', update: Y.encodeStateAsUpdate(doc), contentHash: contentHash(doc), authorIds: ['alice'] })).toBe(false);

    const reopened = new FileHistoryStore(directory);
    const list = await reopened.list('doc-a');
    expect(list).toHaveLength(1);
    expect(list[0].authorIds).toEqual(['alice']);
    const restored = new Y.Doc();
    Y.applyUpdate(restored, (await reopened.getUpdate('doc-a', list[0].id))!);
    expect(firstParagraphText(restored).toString()).toBe('first');
    restored.destroy();
    doc.destroy();
  });

  it('caps history and removes expired snapshot files', async () => {
    const doc = new Y.Doc();
    seedRichDocument(doc, [{ text: 'x' }]);
    for (let i = 0; i < MAX_SNAPSHOTS + 1; i += 1) {
      firstParagraphText(doc).insert(firstParagraphText(doc).length, String(i % 10));
      await history.record({ docName: 'doc-b', update: Y.encodeStateAsUpdate(doc), contentHash: contentHash(doc), authorIds: [] });
    }
    expect(await history.list('doc-b')).toHaveLength(MAX_SNAPSHOTS);
    doc.destroy();
  });

  it('returns no snapshot for an unknown id or document', async () => {
    expect(await history.getUpdate('doc-a', 'missing')).toBeUndefined();
    expect(await history.list('other')).toEqual([]);
  });

  it('resolves changed author names and escapes rich-text preview content', () => {
    const doc = new Y.Doc();
    seedRichDocument(doc, [{ text: '<script>alert(1)</script>', marks: { bold: true } }]);
    const profiles = doc.getMap<string>('userProfiles');
    profiles.set('alice', 'Alice');
    expect(authorNames(doc, ['alice'])).toEqual(['Alice']);
    profiles.set('alice', 'Alicia');
    expect(authorNames(doc, ['alice'])).toEqual(['Alicia']);
    const html = renderHistoryPreview(Y.encodeStateAsUpdate(doc));
    expect(html.html).toContain('<strong>&lt;script&gt;alert(1)&lt;/script&gt;</strong>');
    expect(html.html).not.toContain('<script>');
    expect(html.fontId).toBe('default');
    firstParagraphText(doc).format(0, firstParagraphText(doc).length, { fontSize: { size: 18 } });
    expect(renderHistoryPreview(Y.encodeStateAsUpdate(doc)).html).toContain('font-size:18px');
    const beforeAlignment = contentHash(doc);
    firstParagraph(doc).setAttribute('textAlign', 'justify');
    expect(contentHash(doc)).not.toBe(beforeAlignment);
    expect(renderHistoryPreview(Y.encodeStateAsUpdate(doc)).html).toContain('<p style="text-align:justify">');
    firstParagraph(doc).setAttribute('textAlign', 'url(javascript:alert(1))');
    expect(renderHistoryPreview(Y.encodeStateAsUpdate(doc)).html).not.toContain('text-align:');
    doc.destroy();
  });

  it('records deleting all content and restores an earlier version', async () => {
    const service = new VersionHistoryService(new FileDocumentPersistence(directory), history);
    const doc = new Y.Doc();
    await service.load('doc-a', doc);
    doc.getMap('userProfiles').set('alice', 'Alice');
    await service.save('doc-a', doc);
    expect(await history.list('doc-a')).toEqual([]);

    seedRichDocument(doc, [{ text: 'before deletion' }]);
    firstParagraph(doc).setAttribute('textAlign', 'center');
    doc.getMap('documentSettings').set('fontFamily', 'spectral');
    service.observe('doc-a', doc, 'alice');
    await service.save('doc-a', doc);
    const originalId = (await history.list('doc-a'))[0].id;

    doc.getXmlFragment('default').delete(0, 1);
    doc.getMap('documentSettings').set('fontFamily', 'mono');
    service.observe('doc-a', doc, 'alice');
    await service.save('doc-a', doc);
    expect(await history.list('doc-a')).toHaveLength(2);
    expect((await service.preview('doc-a', (await history.list('doc-a'))[0].id)).html).toBe('');
    expect((await service.preview('doc-a', (await history.list('doc-a'))[0].id)).fontId).toBe('mono');

    const { precondition } = await service.preview('doc-a', originalId, doc);
    expect(await service.restore('doc-a', originalId, doc, 'alice', CURRENT_CONTRACT, precondition)).toBeGreaterThan(0);
    expect(firstParagraphText(doc).toString()).toBe('before deletion');
    expect(firstParagraph(doc).getAttribute('textAlign')).toBe('center');
    expect(doc.getMap('documentSettings').get('fontFamily')).toBe('spectral');
    expect(await history.list('doc-a')).toHaveLength(3);
    doc.destroy();
  });

  it('records font-only changes and previews the font stored in each snapshot', async () => {
    const service = new VersionHistoryService(new FileDocumentPersistence(directory), history);
    const doc = new Y.Doc();
    await service.load('doc-font', doc);
    seedRichDocument(doc, [{ text: 'same text' }]);
    service.observe('doc-font', doc, 'alice');
    await service.save('doc-font', doc);
    const originalId = (await history.list('doc-font'))[0].id;

    doc.getMap('documentSettings').set('fontFamily', 'spectral');
    service.observe('doc-font', doc, 'alice');
    await service.save('doc-font', doc);
    const versions = await history.list('doc-font');
    expect(versions).toHaveLength(2);
    expect((await service.preview('doc-font', originalId)).fontId).toBe('default');
    expect((await service.preview('doc-font', versions[0].id)).fontId).toBe('spectral');

    const reloaded = new Y.Doc();
    await new VersionHistoryService(new FileDocumentPersistence(directory), history).load('doc-font', reloaded);
    expect(reloaded.getMap('documentSettings').get('fontFamily')).toBe('spectral');
    reloaded.destroy();

    const { precondition } = await service.preview('doc-font', originalId, doc);
    await service.restore('doc-font', originalId, doc, 'alice', CURRENT_CONTRACT, precondition);
    expect(doc.getMap('documentSettings').has('fontFamily')).toBe(false);
    expect((await service.preview('doc-font', (await history.list('doc-font'))[0].id)).fontId).toBe('default');
    doc.destroy();
  });
});
