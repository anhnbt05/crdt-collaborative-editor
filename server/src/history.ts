import { randomUUID } from 'node:crypto';

export interface HistoryEntry {
  id: string;
  docName: string;
  timestamp: number;
  size: number;
}

export const MAX_SNAPSHOTS = 50;

interface DocumentHistory {
  entries: HistoryEntry[];
  updates: Map<string, Uint8Array>;
}

export class InMemoryHistoryStore {
  private readonly documents = new Map<string, DocumentHistory>();

  record(docName: string, update: Uint8Array): void {
    let history = this.documents.get(docName);
    if (!history) {
      history = { entries: [], updates: new Map() };
      this.documents.set(docName, history);
    }

    const timestamp = Date.now();
    const id = `${docName}-${timestamp}-${randomUUID()}`;
    history.entries.unshift({ id, docName, timestamp, size: update.byteLength });
    history.updates.set(id, update.slice());
    while (history.entries.length > MAX_SNAPSHOTS) {
      const expired = history.entries.pop();
      if (expired) history.updates.delete(expired.id);
    }
  }

  list(docName: string): HistoryEntry[] {
    return this.documents.get(docName)?.entries.map((entry) => ({ ...entry })) ?? [];
  }

  getUpdate(docName: string, id: string): Uint8Array | undefined {
    return this.documents.get(docName)?.updates.get(id)?.slice();
  }
}
