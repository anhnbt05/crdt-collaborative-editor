import { sql } from 'drizzle-orm';
import type { Database } from '../database/connection';
import type { IndexJob } from '../../domain/hybridDocumentSearch';

/** Durable, coalescing jobs. A worker can acknowledge only the version it claimed. */
export class PostgresSearchQueue {
  constructor(private readonly db: Database) {}

  async enqueue(id: string) {
    await this.db.execute(sql`insert into syncwrite.search_jobs(document_id)
      select id from syncwrite.documents where id=${id} and deleted_at is null
      on conflict(document_id) do update set version=search_jobs.version+1,
        attempts=0, available_at=now()`);
  }

  async reconcile(model: string) {
    await this.db.execute(sql`delete from syncwrite.search_documents s using syncwrite.documents d
      where s.document_id=d.id and d.deleted_at is not null`);
    await this.db.execute(sql`delete from syncwrite.search_jobs j using syncwrite.documents d
      where j.document_id=d.id and d.deleted_at is not null`);
    await this.db.execute(sql`insert into syncwrite.search_jobs(document_id)
      select d.id from syncwrite.documents d
      left join syncwrite.search_documents s on s.document_id=d.id
      where d.deleted_at is null and
        (s.document_id is null or s.model<>${model} or s.indexed_at<d.updated_at)
      on conflict(document_id) do nothing`);
  }

  async claim(): Promise<IndexJob | null> {
    const result = await this.db.execute(sql`update syncwrite.search_jobs j
      set available_at=now()+interval '5 minutes'
      where document_id=(select document_id from syncwrite.search_jobs
        where available_at<=now() order by available_at, document_id
        for update skip locked limit 1)
      returning document_id, version, attempts`);
    const row = result.rows[0];
    return row ? { documentId: row.document_id as string, version: row.version as number, attempts: row.attempts as number } : null;
  }

  async retry(job: IndexJob) {
    const seconds = Math.min(300, 2 ** Math.min(job.attempts + 1, 8));
    await this.db.execute(sql`update syncwrite.search_jobs set attempts=attempts+1,
      available_at=now()+${seconds}*interval '1 second'
      where document_id=${job.documentId} and version=${job.version}`);
  }

  async discard(job: IndexJob) {
    await this.db.execute(sql`delete from syncwrite.search_jobs
      where document_id=${job.documentId} and version=${job.version}`);
  }
}
