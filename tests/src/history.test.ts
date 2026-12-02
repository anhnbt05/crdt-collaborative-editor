import { describe, it, expect, beforeEach } from 'vitest';
import * as Y from 'yjs';
import { InMemoryHistoryStore, MAX_SNAPSHOTS } from '../../server/src/history';

function newDocWithText(text: string): Y.Doc {
  const doc = new Y.Doc();
  doc.getText('t').insert(0, text);
  return doc;
}

describe('history store', () => {
  let history: InMemoryHistoryStore;

  beforeEach(() => {
    history = new InMemoryHistoryStore();
  });

  it('records a snapshot and lists it', () => {
    history.record('doc-a', Y.encodeStateAsUpdate(newDocWithText('hello')));
    const list = history.list('doc-a');
    expect(list).toHaveLength(1);
    expect(list[0].docName).toBe('doc-a');
    expect(list[0].size).toBeGreaterThan(0);
    expect(typeof list[0].id).toBe('string');
  });

  it('caps entries at MAX_SNAPSHOTS', () => {
    const update = Y.encodeStateAsUpdate(newDocWithText('x'));
    for (let i = 0; i < MAX_SNAPSHOTS + 10; i++) {
      history.record('doc-b', update);
    }
    expect(history.list('doc-b')).toHaveLength(MAX_SNAPSHOTS);
  });

  it('restores a snapshot into a fresh doc', () => {
    history.record('doc-a', Y.encodeStateAsUpdate(newDocWithText('restore me')));
    const entry = history.list('doc-a')[0];
    const restored = new Y.Doc();
    Y.applyUpdate(restored, history.getUpdate('doc-a', entry.id)!);
    expect(restored.getText('t').toString()).toBe('restore me');
    restored.destroy();
  });

  it('returns undefined for unknown snapshot id', () => {
    expect(history.getUpdate('doc-a', 'missing')).toBeUndefined();
  });

  it('isolates snapshots between server instances', () => {
    history.record('doc-a', Y.encodeStateAsUpdate(newDocWithText('private')));
    expect(new InMemoryHistoryStore().list('doc-a')).toEqual([]);
  });
});
