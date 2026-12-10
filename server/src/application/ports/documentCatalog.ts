import type { CatalogDocument } from '../../domain/documentCatalog';

/** Inventory and durable deletion intent; independent of the persistence format. */
export interface DocumentCatalogPort {
  list(): Promise<CatalogDocument[]>;
  markDeleted(storageKey: string): Promise<CatalogDocument>;
  markPurged(storageKey: string): Promise<void>;
}

export interface DocumentAvailability {
  ready(): Promise<void>;
  requireActive(docId: string): void;
  requireStorageActive(storageKey: string): void;
}
