/**
 * History Store Unit Tests — snapshot recording, cap, restore roundtrip
 */
import { describe, it, expect, beforeEach } from 'vitest';
import * as Y from 'yjs';
import {
  recordHistorySnapshot,
  listHistory,
  getHistoryUpdate,
  clearHistory,
} from '../../server/src/history';

const MAX_SNAPSHOTS = 50;

function newDocWithText(text: string): Y.Doc {
  const doc = new Y.Doc();
  doc.getText('t').insert(0, text);
  return doc;
}

describe('history store', () => {
  beforeEach(() => {
    clearHistory('doc-a');
    clearHistory('doc-b');
  });

  it('records a snapshot and lists it', () => {
    recordHistorySnapshot('doc-a', Y.encodeStateAsUpdate(newDocWithText('hello')));
    const list = listHistory('doc-a');
    expect(list).toHaveLength(1);
    expect(list[0].docName).toBe('doc-a');
    expect(list[0].size).toBeGreaterThan(0);
    expect(typeof list[0].id).toBe('string');
  });

  it('caps entries at MAX_SNAPSHOTS', () => {
    const update = Y.encodeStateAsUpdate(newDocWithText('x'));
    for (let i = 0; i < MAX_SNAPSHOTS + 10; i++) {
      recordHistorySnapshot('doc-b', update);
    }
    expect(listHistory('doc-b')).toHaveLength(MAX_SNAPSHOTS);
  });

  it('restores a snapshot into a fresh doc', () => {
    recordHistorySnapshot('doc-a', Y.encodeStateAsUpdate(newDocWithText('restore me')));
    const entry = listHistory('doc-a')[0];
    const restored = new Y.Doc();
    Y.applyUpdate(restored, getHistoryUpdate('doc-a', entry.id)!);
    expect(restored.getText('t').toString()).toBe('restore me');
  });

  it('returns undefined for unknown snapshot id', () => {
    expect(getHistoryUpdate('doc-a', 'missing')).toBeUndefined();
  });
});
