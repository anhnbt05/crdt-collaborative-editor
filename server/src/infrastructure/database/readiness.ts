import { sql } from 'drizzle-orm';
import type { Database } from './connection';

/** Validate required schema columns without scanning account or document data. */
export async function assertDatabaseReady(db: Database) {
  await db.execute(sql`select w.id, c.author_user_id, e.document_id, u.system_role
    from syncwrite.workspaces w cross join syncwrite.comments c
    cross join syncwrite.email_outbox e cross join syncwrite.users u
    cross join syncwrite.ai_sharing_receipts a
    cross join syncwrite.workspace_background_images b
    cross join syncwrite.document_search s limit 0`);
}

export async function assertSearchReady(db: Database) {
  await db.execute(sql`select s.content_hash, p.embedding, p.terms, j.version
    from syncwrite.search_documents s cross join syncwrite.search_passages p
    cross join syncwrite.search_jobs j limit 0`);
}
