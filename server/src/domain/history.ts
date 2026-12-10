import type { CollaborationContract } from '../../../shared/compatibility';
import type { HistoryMetadata } from '../../../shared/historyMetadata';

export type HistoryKind = 'edit' | 'restore';

export interface HistoryEntry extends HistoryMetadata {
  id: string;
  docName: string;
  timestamp: number;
  size: number;
  contentHash: string;
  authorIds: string[];
  kind: HistoryKind;
  contract?: CollaborationContract;
}

export interface RecordVersion {
  docName: string;
  update: Uint8Array;
  contentHash: string;
  authorIds: string[];
  kind?: HistoryKind;
  contract?: CollaborationContract;
}
