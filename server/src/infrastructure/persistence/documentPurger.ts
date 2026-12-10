import { rm } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { isStorageKey } from '../../domain/documentCatalog';
import { DocumentAdminError } from '../../domain/documentAdminErrors';
import type { FileDocumentPersistence } from './fileDocumentPersistence';
import type { FileImageStore } from './fileImageStore';

/** File adapter validates absolute cleanup targets before deleting document-owned directories. */
export class FileDocumentPurger {
  constructor(
    private readonly directory: string,
    private readonly persistence: FileDocumentPersistence,
    private readonly images: FileImageStore,
  ) {}
  async purge(storageKey: string): Promise<void> {
    if (!isStorageKey(storageKey)) throw new DocumentAdminError('invalid-storage-key');
    const root = resolve(this.directory);
    const history = resolve(root, 'history', storageKey);
    const contract = resolve(root, `${storageKey}.contract.json`);
    if (![history, contract].every((path) => path.startsWith(root + sep))) throw new Error('Invalid cleanup path');
    await this.persistence.removeStorageKey(storageKey);
    await this.images.removeStorageKey(storageKey);
    await rm(history, { recursive: true, force: true });
    await rm(contract, { force: true });
  }
}
