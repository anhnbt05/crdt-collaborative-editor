import type { Database } from '../infrastructure/database/connection';
import type { AccessService } from '../application/ports/access';
import type { HybridDocumentSearchFactory } from '../application/ports/documentSearch';
import { IndexDocument } from '../application/services/indexDocument';
import { SearchDocuments } from '../application/services/searchDocuments';
import { SearchWorker } from '../infrastructure/ai/searchWorker';
import { searchFingerprint } from '../infrastructure/ai/searchFingerprint';
import { postgresSearchIndex } from '../infrastructure/persistence/postgresSearchIndex';
import { configuredSearchEmbeddings } from './searchEmbeddings';

/** Select infrastructure once; the application layer knows neither Postgres nor Gemini. */
export function configuredDocumentSearch(
  db: Database, access: AccessService, env: NodeJS.ProcessEnv,
): HybridDocumentSearchFactory | undefined {
  const embeddings = configuredSearchEmbeddings(env);
  if (!embeddings) return;
  const index = postgresSearchIndex(db);
  return (content, revision, indexingContent) => ({
    application: new SearchDocuments(index, embeddings, content, access, searchFingerprint, revision),
    lifecycle: new SearchWorker(index, new IndexDocument(index, indexingContent, embeddings, searchFingerprint), embeddings.model),
  });
}
