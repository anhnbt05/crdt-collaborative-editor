export interface HistoryMetadata {
  name: string;
  pinned: boolean;
  metadataVersion: number;
}

export interface HistoryMetadataUpdate {
  entry: (HistoryMetadata & { id: string }) | null;
  cleanupFailed?: boolean;
}

export const MAX_HISTORY_NAME_LENGTH = 80;
export const MAX_PINNED_SNAPSHOTS = 20;
export const MAX_UNPINNED_SNAPSHOTS = 200;
