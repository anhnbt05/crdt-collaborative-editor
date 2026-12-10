import { MAX_HISTORY_NAME_LENGTH, MAX_PINNED_SNAPSHOTS, MAX_UNPINNED_SNAPSHOTS } from '../../../shared/historyMetadata';
import type { HistoryEntry } from './history';
import { HistoryMetadataError } from './historyErrors';

export function retainedEntries(entries: HistoryEntry[]): HistoryEntry[] {
  let ordinary = 0;
  return entries.filter((entry) => entry.pinned || ++ordinary <= MAX_UNPINNED_SNAPSHOTS);
}

export function validateHistoryMetadata(input: Record<string, unknown>): void {
  if (
    !Number.isSafeInteger(input.metadataVersion) ||
    Number(input.metadataVersion) < 0 ||
    (!('name' in input) && !('pinned' in input)) ||
    ('name' in input &&
      (typeof input.name !== 'string' ||
        /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u.test(input.name) ||
        [...input.name.trim()].length > MAX_HISTORY_NAME_LENGTH)) ||
    ('pinned' in input && typeof input.pinned !== 'boolean') ||
    ('confirmRemoval' in input && typeof input.confirmRemoval !== 'boolean')
  )
    throw new HistoryMetadataError('invalid-metadata');
}

/** Apply the optimistic metadata policy while the repository holds its document write lock. */
export function planHistoryMetadata(entries: HistoryEntry[], id: string, input: Record<string, unknown>) {
  validateHistoryMetadata(input);
  const entry = entries.find((item) => item.id === id);
  if (!entry) throw new HistoryMetadataError('snapshot-not-found');
  if (entry.metadataVersion !== input.metadataVersion) throw new HistoryMetadataError('metadata-conflict');
  if (entry.metadataVersion === Number.MAX_SAFE_INTEGER) throw new HistoryMetadataError('metadata-version-exhausted');
  if (input.pinned === true && !entry.pinned && entries.filter((item) => item.pinned).length >= MAX_PINNED_SNAPSHOTS) {
    throw new HistoryMetadataError('pin-limit-reached');
  }
  const updated = {
    ...entry,
    name: typeof input.name === 'string' ? input.name.trim() : entry.name,
    pinned: typeof input.pinned === 'boolean' ? input.pinned : entry.pinned,
    metadataVersion: entry.metadataVersion + 1,
  };
  const next = retainedEntries(entries.map((item) => (item.id === id ? updated : item)));
  const retained = next.some((item) => item.id === id);
  if (!retained && input.confirmRemoval !== true) throw new HistoryMetadataError('unpin-confirmation-required');
  return { next, entry: retained ? updated : null };
}
