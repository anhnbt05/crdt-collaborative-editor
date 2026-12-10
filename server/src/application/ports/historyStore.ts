import type { HistoryEntry, RecordVersion } from '../../domain/history';

export interface HistoryStore {
  list(docName: string): Promise<HistoryEntry[]>;
  getUpdate(docName: string, id: string): Promise<Uint8Array | undefined>;
  record(input: RecordVersion): Promise<boolean>;
  updateMetadata(
    docName: string,
    id: string,
    input: Record<string, unknown>,
  ): Promise<{ entry: HistoryEntry | null; cleanupFailed?: boolean }>;
}
