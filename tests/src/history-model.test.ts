import { describe, expect, it } from 'vitest';
import {
  GROUP_MS,
  groupHistory,
  reconcileHistory,
  updateHistoryMetadata,
  type HistoryEntry,
} from '../../client/src/features/history/model/historyModel';

function version(id: string, overrides: Partial<HistoryEntry> = {}): HistoryEntry {
  return {
    id,
    timestamp: 0,
    size: 128,
    kind: 'edit',
    authors: ['Alice'],
    name: '',
    pinned: false,
    metadataVersion: 0,
    ...overrides,
  };
}

describe('history list', () => {
  it('keeps server order at the time boundary and omits empty groups when filtering', () => {
    const newest = version('newest', { timestamp: GROUP_MS + 1 });
    const boundary = version('boundary', { timestamp: GROUP_MS, pinned: true });
    const previous = version('previous', { timestamp: GROUP_MS - 1 });
    const entries = [newest, boundary, previous];

    expect(groupHistory(entries, false)).toEqual([[GROUP_MS, [newest, boundary]], [0, [previous]]]);
    expect(groupHistory(entries, true)).toEqual([[GROUP_MS, [boundary]]]);
  });

  it('preserves newer metadata during refresh while updating authors and dropping expired versions', () => {
    const pinned = version('one', { name: 'Reviewed', pinned: true, metadataVersion: 2 });
    const incoming = version('one', { authors: ['Bob'], metadataVersion: 1 });
    const newest = version('two');

    expect(reconcileHistory([pinned, version('expired')], [newest, incoming])).toEqual([
      newest,
      { ...pinned, authors: ['Bob'] },
    ]);
  });

  it('accepts newer server metadata and ignores a delayed update from an earlier edit', () => {
    const original = version('one');
    const latest = version('one', { name: 'Reviewed', metadataVersion: 2 });
    const refreshed = reconcileHistory([original], [latest]);

    expect(refreshed).toEqual([latest]);
    expect(updateHistoryMetadata(refreshed, original.id, { entry: original })).toEqual([latest]);
  });

  it('updates only the target and removes it if it was pruned after unpinning', () => {
    const other = version('two');
    const entry = { id: 'one', name: 'Draft', pinned: true, metadataVersion: 1 };
    const updated = updateHistoryMetadata([version('one'), other], entry.id, { entry });

    expect(updated).toEqual([version('one', entry), other]);
    expect(updateHistoryMetadata(updated, entry.id, { entry: null })).toEqual([other]);
  });
});
