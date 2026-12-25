import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { sql } from 'drizzle-orm';
import { loadLocalEnvironment } from '../bootstrap/environment';
import { configuredSearchEmbeddings } from '../bootstrap/searchEmbeddings';
import { connectDatabase } from '../infrastructure/database/connection';
import { assertSearchReady } from '../infrastructure/database/readiness';
import { postgresSearchIndex } from '../infrastructure/persistence/postgresSearchIndex';
import { FileDocumentPersistence } from '../infrastructure/persistence/fileDocumentPersistence';
import { StoredSearchDocuments } from '../infrastructure/ai/storedSearchDocuments';
import { searchFingerprint } from '../infrastructure/ai/searchFingerprint';
import { SearchWorker } from '../infrastructure/ai/searchWorker';
import { IndexDocument } from '../application/services/indexDocument';

loadLocalEnvironment();

/** Prime projections without starting a second collaboration server or writing Yjs files. */
async function main() {
  if (process.argv.slice(2).join(' ') !== '--run')
    throw new Error('Pass --run to explicitly backfill document search');
  const embeddings = configuredSearchEmbeddings(process.env);
  if (!embeddings || !process.env.DATABASE_URL || !process.env.CRDT_DATA_DIR)
    throw new Error('Search, database and the authoritative CRDT_DATA_DIR must be configured');
  const { db, pool } = connectDatabase(process.env.DATABASE_URL);
  let worker: SearchWorker | undefined;
  try {
    await assertSearchReady(db);
    const index = postgresSearchIndex(db);
    // The command only reads files. SQL publication still fences against deletion;
    // serving any resulting passage requires the normal live-content/ACL checks.
    const content = new StoredSearchDocuments(
      new FileDocumentPersistence(resolve(process.env.CRDT_DATA_DIR)), () => {},
    );
    await index.reconcile(embeddings.model);
    worker = new SearchWorker(
      index, new IndexDocument(index, content, embeddings, searchFingerprint), embeddings.model,
    );
    worker.start();
    const deadline = Date.now() + 10 * 60_000;
    while (Date.now() < deadline) {
      await delay(1000);
      const jobs = await db.execute(sql`select count(*)::int as count from syncwrite.search_jobs`);
      if (jobs.rows[0]?.count === 0) break;
    }
    await worker.close();
    worker = undefined;
    const summary = await db.execute(sql`select
      (select count(*)::int from syncwrite.documents where deleted_at is null) as active_documents,
      (select count(*)::int from syncwrite.search_documents) as indexed_documents,
      (select count(*)::int from syncwrite.search_passages where embedding is not null) as vector_passages,
      (select count(*)::int from syncwrite.search_jobs) as pending_jobs`);
    const status = summary.rows[0];
    console.log(JSON.stringify({ operation: 'document_search_backfill', ...status }));
    if (status?.pending_jobs !== 0 || status.indexed_documents !== status.active_documents)
      process.exitCode = 1;
  } finally {
    try {
      await worker?.close();
    } finally {
      await pool.end();
    }
  }
}

main().catch(() => {
  console.error('Document search backfill failed; inspect configuration privately. No document content was logged.');
  process.exitCode = 1;
});
