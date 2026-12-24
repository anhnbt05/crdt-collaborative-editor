import { sql } from 'drizzle-orm';
import * as Y from 'yjs';
import type {
  AiDocumentSearch,
  AiSearchCandidates,
} from '../../application/ports/aiDocuments';
import { searchTerms } from '../../domain/documentSearch';
import type { Database } from '../database/connection';
import { documentText, MAX_AI_TEXT } from './documentText';

const CANDIDATES = 10;
const QUERY_TERMS = 32;

/** Documents the account owns or was invited to, matching the assistant's document list. */
const accessible = (userId: string) => sql`accessible as (
  select id from syncwrite.documents where owner_id=${userId} and deleted_at is null
  union
  select d.id from syncwrite.document_members m join syncwrite.documents d on d.id=m.document_id
  where m.user_id=${userId} and d.deleted_at is null)`;

/**
 * Keyword index refreshed by the searches that need it. Every content save advances
 * documents.updated_at, so a differing copy marks a document as missing or out of date.
 */
export class PostgresDocumentSearch implements AiDocumentSearch {
  constructor(
    private readonly db: Database,
    private readonly load: (id: string) => Promise<Uint8Array | undefined>,
    // Stay well inside the assistant's 10-second backend timeout; later searches continue.
    private readonly budgetMs = 5000,
  ) {}

  async search(userId: string, query: string): Promise<AiSearchCandidates> {
    const terms = searchTerms(query).slice(0, QUERY_TERMS);
    if (!terms.length)
      return { document_ids: [], has_more: false, incomplete: false };
    const incomplete = await this.refresh(userId);
    // ponytail: scans the caller's own index rows; add a GIN index on terms if accounts
    // grow to thousands of documents.
    const { rows } = await this.db.execute(sql`with ${accessible(userId)},
      matches as (
        select s.document_id, word.term
        from accessible a join syncwrite.document_search s on s.document_id=a.id
        cross join lateral unnest(s.terms) word(term)
        where word.term = any(${sql.param(terms)}::text[])),
      weights as (
        select term, ln(1 + ((select count(*) from accessible) - count(*) + 0.5) / (count(*) + 0.5)) as weight
        from matches group by term)
      select m.document_id from matches m join weights w on w.term=m.term
      group by m.document_id order by sum(w.weight) desc, m.document_id
      limit ${CANDIDATES + 1}`);
    return {
      document_ids: rows
        .slice(0, CANDIDATES)
        .map((row) => row.document_id as string),
      has_more: rows.length > CANDIDATES,
      incomplete,
    };
  }

  /** Returns whether any document still has missing or outdated terms. */
  private async refresh(userId: string): Promise<boolean> {
    const deadline = Date.now() + this.budgetMs;
    const { rows } = await this.db.execute(sql`with ${accessible(userId)}
      select d.id, d.title, d.updated_at::text as version
      from accessible a join syncwrite.documents d on d.id=a.id
      left join syncwrite.document_search s on s.document_id=d.id
      where s.source_updated_at is distinct from d.updated_at
      order by d.updated_at desc`);
    let incomplete = false;
    for (const row of rows) {
      if (Date.now() >= deadline) return true;
      const id = row.id as string;
      let terms: string[];
      try {
        terms = await this.terms(id, row.title as string);
      } catch {
        // One unreadable document must not disable search for the others.
        incomplete = true;
        continue;
      }
      // The row lock orders this insert against deletion, which erases the terms.
      await this.db.execute(sql`insert into syncwrite.document_search as s
        (document_id, source_updated_at, terms)
        select id, ${row.version}::timestamptz, ${sql.param(terms)}::text[]
        from syncwrite.documents where id=${id} and deleted_at is null for share
        on conflict (document_id) do update
        set source_updated_at=excluded.source_updated_at, terms=excluded.terms
        where s.source_updated_at < excluded.source_updated_at`);
    }
    return incomplete;
  }

  private async terms(id: string, title: string): Promise<string[]> {
    const document = new Y.Doc();
    try {
      // Read the saved file: opening a live connection would itself advance updated_at.
      const update = await this.load(id);
      if (update) Y.applyUpdate(document, update);
      const { text } = documentText(document);
      // The assistant cannot read longer documents, so never offer them as candidates.
      return text.length > MAX_AI_TEXT ? [] : searchTerms(`${title}\n${text}`);
    } finally {
      document.destroy();
    }
  }
}
