import { sql } from 'drizzle-orm';
import type { Database } from '../database/connection';
import type { IndexJob, SearchProjection } from '../../domain/hybridDocumentSearch';

/** Replace a document projection atomically, fenced against deletion and newer jobs. */
export class PostgresSearchProjections {
  constructor(private readonly db: Database) {}

  async get(id: string): Promise<SearchProjection | null> {
    const result = await this.db.execute(sql`select s.*,
      coalesce((select jsonb_agg(jsonb_build_object('start',c.start_offset,'text',c.content,
        'embedding',c.embedding::text) order by c.start_offset)
        from syncwrite.search_passages c where c.document_id=s.document_id), '[]'::jsonb) as chunks
      from syncwrite.search_documents s where s.document_id=${id}`);
    const row = result.rows[0];
    if (!row) return null;
    return {
      documentId: id, title: row.title as string, revision: row.revision as string,
      contentHash: row.content_hash as string, model: row.model as string,
      chunks: (row.chunks as Array<{ start: number; text: string; embedding: string | null }>).map(chunk => ({
        ...chunk, embedding: chunk.embedding ? JSON.parse(chunk.embedding) as number[] : null,
      })),
    };
  }

  async complete(job: IndexJob, projection: SearchProjection) {
    await this.db.transaction(async tx => {
      // Match the document-before-job lock order used by deletion cleanup.
      const active = await tx.execute(sql`select id from syncwrite.documents
        where id=${job.documentId} and deleted_at is null for update`);
      if (!active.rows.length) return;
      const current = await tx.execute(sql`select version from syncwrite.search_jobs
        where document_id=${job.documentId} and version=${job.version} for update`);
      if (!current.rows.length) return;
      await tx.execute(sql`insert into syncwrite.search_documents
        (document_id,title,revision,content_hash,model,indexed_at)
        values(${projection.documentId},${projection.title},${projection.revision},${projection.contentHash},${projection.model},now())
        on conflict(document_id) do update set title=excluded.title, revision=excluded.revision,
          content_hash=excluded.content_hash, model=excluded.model, indexed_at=excluded.indexed_at`);
      await tx.execute(sql`delete from syncwrite.search_passages where document_id=${job.documentId}`);
      if (!projection.chunks.length) return;
      const rows = projection.chunks.map(chunk => ({
        start_offset: chunk.start, content: chunk.text,
        embedding: chunk.embedding ? JSON.stringify(chunk.embedding) : null,
      }));
      await tx.execute(sql`insert into syncwrite.search_passages(document_id,start_offset,title,content,embedding)
        select ${job.documentId}, x.start_offset, ${projection.title}, x.content, x.embedding::vector(768)
        from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb)
        as x(start_offset integer, content text, embedding text)`);
    });
  }
}
