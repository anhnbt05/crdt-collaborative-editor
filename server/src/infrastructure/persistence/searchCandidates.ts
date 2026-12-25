import { sql } from 'drizzle-orm';
import type { Database } from '../database/connection';
import type { SearchCandidate } from '../../domain/hybridDocumentSearch';

/** Exact vector + weighted full-text rankings, combined with reciprocal rank fusion. */
export async function searchCandidates(
  db: Database, userId: string, query: string, vector: number[] | null, model: string,
): Promise<SearchCandidate[]> {
  const semantic = vector
    ? sql`select c.document_id, c.start_offset,
        row_number() over(order by c.embedding <=> ${JSON.stringify(vector)}::vector(768), c.document_id, c.start_offset) as rank
      from syncwrite.search_passages c join allowed a on a.id=c.document_id
      join syncwrite.search_documents s on s.document_id=c.document_id
      where c.embedding is not null and s.model=${model}
      order by c.embedding <=> ${JSON.stringify(vector)}::vector(768), c.document_id, c.start_offset limit 40`
    : sql`select document_id, start_offset, 0::bigint as rank from syncwrite.search_passages where false`;
  const result = await db.execute(sql`with allowed as materialized (
      select d.id from syncwrite.documents d
      where d.deleted_at is null and (d.owner_id=${userId} or exists(
        select 1 from syncwrite.document_members m where m.document_id=d.id and m.user_id=${userId}))
    ), lexical as (
      select document_id, start_offset,
        row_number() over(order by ts_rank_cd(terms,websearch_to_tsquery('simple',${query})) desc,document_id,start_offset) as rank
      from syncwrite.search_passages join allowed on allowed.id=document_id
      where terms @@ websearch_to_tsquery('simple',${query})
      order by ts_rank_cd(terms,websearch_to_tsquery('simple',${query})) desc,document_id,start_offset limit 40
    ), semantic as (${semantic}), ranks as (
      select * from lexical union all select * from semantic
    ), combined as (
      select document_id,start_offset,sum(1.0/(60+rank)) as score
      from ranks group by document_id,start_offset
    ) select a.document_id,a.start_offset,a.title,a.content,s.content_hash
      from combined r join syncwrite.search_passages a using(document_id,start_offset)
      join syncwrite.search_documents s using(document_id)
      order by r.score desc,a.document_id,a.start_offset limit 30`);
  return result.rows.map(row => ({
    documentId: row.document_id as string, start: row.start_offset as number,
    title: row.title as string, text: row.content as string, contentHash: row.content_hash as string,
  }));
}

export async function searchPending(db: Database, userId: string, model: string): Promise<boolean> {
  const result = await db.execute(sql`select exists(
    select 1 from syncwrite.documents d
    where d.deleted_at is null and (d.owner_id=${userId} or exists(
      select 1 from syncwrite.document_members m where m.document_id=d.id and m.user_id=${userId}))
    and (exists(select 1 from syncwrite.search_jobs j where j.document_id=d.id)
      or not exists(select 1 from syncwrite.search_documents s where s.document_id=d.id
        and s.model=${model} and s.indexed_at>=d.updated_at))
  ) as pending`);
  return result.rows[0]?.pending === true;
}
