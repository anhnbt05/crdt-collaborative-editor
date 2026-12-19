import type { HistoryMetadata, HistoryMetadataUpdate } from '../../../../../shared/historyMetadata';

export interface HistoryEntry extends HistoryMetadata {
  id: string;
  timestamp: number;
  size: number;
  authors: string[];
  kind: 'edit' | 'restore';
}

export const GROUP_MS = 10 * 60 * 1000;

export function formatTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
}

export function formatDate(timestamp: number): string {
  return new Date(timestamp).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function groupHistory(entries: HistoryEntry[], onlyPinned: boolean) {
  const groups = new Map<number, HistoryEntry[]>();
  for (const entry of entries) {
    if (onlyPinned && !entry.pinned) continue;
    const start = Math.floor(entry.timestamp / GROUP_MS) * GROUP_MS;
    const group = groups.get(start);
    if (group) group.push(entry);
    else groups.set(start, [entry]);
  }
  return [...groups];
}

function withMetadata(entry: HistoryEntry, metadata: HistoryMetadata): HistoryEntry {
  const { name, pinned, metadataVersion } = metadata;
  return { ...entry, name, pinned, metadataVersion };
}

export function reconcileHistory(current: HistoryEntry[], incoming: HistoryEntry[]): HistoryEntry[] {
  const existing = new Map(current.map((entry) => [entry.id, entry]));
  return incoming.map((entry) => {
    const previous = existing.get(entry.id);
    return previous && previous.metadataVersion > entry.metadataVersion ? withMetadata(entry, previous) : entry;
  });
}

export function updateHistoryMetadata(current: HistoryEntry[], id: string, { entry }: HistoryMetadataUpdate) {
  if (!entry) return current.filter((item) => item.id !== id);
  return current.map((item) =>
    item.id === entry.id && item.metadataVersion <= entry.metadataVersion ? withMetadata(item, entry) : item,
  );
}
