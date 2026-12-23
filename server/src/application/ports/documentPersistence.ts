import type { MutationReceipt } from '../../domain/mutationReceipt';

export interface StoredDocument {
  update: Uint8Array;
  restoreGeneration: number;
  receipts?: MutationReceipt[];
}

export interface DocumentPersistence {
  load(name: string): Promise<Uint8Array | undefined>;
  loadRecord(name: string): Promise<StoredDocument | undefined>;
  store(
    name: string,
    state: Uint8Array,
    restoreGeneration?: number,
  ): Promise<void>;
}
