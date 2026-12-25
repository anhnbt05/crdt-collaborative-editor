import * as Y from 'yjs';
import type { DocumentPersistence } from '../../application/ports/documentPersistence';
import type { SearchContent } from '../../application/ports/documentSearch';
import { RequestError } from '../../domain/requestError';
import { captureAiDocument } from './documentText';

/** Background reads must not open live rooms, save files or advance catalog timestamps. */
export class StoredSearchDocuments implements SearchContent {
  constructor(
    private readonly persistence: Pick<DocumentPersistence, 'loadRecord'>,
    private readonly validate: (id: string) => void,
  ) {}

  async read(id: string) {
    this.validate(id);
    const record = await this.persistence.loadRecord(id);
    this.validate(id);
    if (!record) throw new RequestError(404, 'document_not_found');
    const document = new Y.Doc();
    try {
      Y.applyUpdate(document, record.update);
      return captureAiDocument(id, document, record.restoreGeneration);
    } finally {
      document.destroy();
    }
  }
}
