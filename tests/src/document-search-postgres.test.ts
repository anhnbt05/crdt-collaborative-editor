import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite-pgvector';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { Database } from '../../server/src/infrastructure/database/connection';
import { postgresSearchIndex } from '../../server/src/infrastructure/persistence/postgresSearchIndex';
import { IndexDocument } from '../../server/src/application/services/indexDocument';
import { SearchDocuments } from '../../server/src/application/services/searchDocuments';
import { searchFingerprint } from '../../server/src/infrastructure/ai/searchFingerprint';
import { documentStorageKey } from '../../server/src/infrastructure/persistence/documentStorageKey';
import type { AiIdentity } from '../../server/src/application/ports/ai';
import type { AiDocumentSnapshot } from '../../server/src/application/ports/aiDocuments';
import type { SearchEmbeddings } from '../../server/src/application/ports/documentSearch';

// Execute the production SQL, pgvector operators, generated tsvectors and migrations.
// PGlite changes only the test transport; it does not mock the database engine.
const pg = new PGlite({ extensions: { vector } });
const db = drizzle(pg) as unknown as Database;
const index = postgresSearchIndex(db);
const model = 'test:768:paragraph-v1';
const embedding = (axis = 0) => Array.from({ length: 768 }, (_, i) => i === axis ? 1 : 0);
const snapshots = new Map<string, AiDocumentSnapshot>();

beforeAll(async () => {
  const journal = JSON.parse(await readFile(new URL('../../server/drizzle/meta/_journal.json', import.meta.url), 'utf8')) as {
    entries: Array<{ tag: string }>;
  };
  for (const entry of journal.entries) {
    const migration = await readFile(new URL(`../../server/drizzle/${entry.tag}.sql`, import.meta.url), 'utf8');
    for (const statement of migration.split('--> statement-breakpoint')) {
      if (statement.trim()) await pg.exec(statement);
    }
  }
}, 60_000);

beforeEach(async () => {
  snapshots.clear();
  await pg.exec('truncate syncwrite.users cascade');
  await pg.exec(`insert into syncwrite.users(id,name,email,email_verified)
    values ('alice','Alice','alice@example.test',true),('bob','Bob','bob@example.test',true);
    insert into syncwrite.workspaces(id,owner_id,name) values ('wa','alice','Alice'),('wb','bob','Bob');`);
});
afterAll(() => pg.close());

it('recovers the early hybrid schema without losing projections or the canonical keyword index', async () => {
  await document('target', 'Preserved projection.');
  // Reproduce the branch migration having run before main's canonical 0006.
  await pg.exec('drop table syncwrite.document_search');
  const migration = await readFile(new URL('../../server/drizzle/0007_hybrid_document_search.sql', import.meta.url), 'utf8');
  for (const statement of migration.split('--> statement-breakpoint')) {
    if (statement.trim()) await pg.exec(statement);
  }
  await pg.exec(`insert into syncwrite.document_search(document_id,source_updated_at,terms)
    values ('target',now(),array['preserved'])`);
  for (const statement of migration.split('--> statement-breakpoint')) {
    if (statement.trim()) await pg.exec(statement);
  }
  expect((await index.projection('target'))!.chunks[0].text).toBe('Preserved projection.');
  expect((await pg.query('select terms from syncwrite.document_search')).rows).toEqual([{ terms: ['preserved'] }]);
});

async function document(id: string, text: string, owner = 'alice', axis = 0) {
  await pg.query(`insert into syncwrite.documents(id,storage_key,workspace_id,owner_id,title)
    values ($1,$2,$3,$4,$5)`, [id, documentStorageKey(id), owner === 'alice' ? 'wa' : 'wb', owner, id]);
  const snapshot = { id, title: id, text, revision: 'r1' };
  snapshots.set(id, snapshot);
  await index.enqueue(id);
  const job = (await index.claim())!;
  expect(job.documentId).toBe(id);
  await index.complete(job, {
    documentId: id, title: id, revision: 'r1', contentHash: searchFingerprint(snapshot), model,
    chunks: [{ start: 0, text, embedding: embedding(axis) }],
  });
  await index.discard(job);
  return snapshot;
}

it('searches beyond twenty documents and combines semantic and lexical matches within current membership', async () => {
  for (let i = 0; i < 25; i++) await document(`filler${i}`, 'Unrelated meeting schedule.', 'alice', 1);
  await document('target', 'Restore an earlier historical snapshot.');
  await document('shared', 'restoreflag', 'bob');
  await document('private', 'restoreflag PRIVATE SECRET', 'bob');
  await pg.exec(`insert into syncwrite.document_members(document_id,user_id,role) values ('shared','alice','viewer');
    update syncwrite.documents set link_role='viewer' where id='private';`);
  const semantic = await index.candidates('alice', 'khôi phục nội dung trước đây', embedding(), model);
  expect(semantic.some(hit => hit.documentId === 'target')).toBe(true);
  expect(semantic.some(hit => hit.documentId === 'private')).toBe(false);
  const hybrid = await index.candidates('alice', 'restoreflag', embedding(), model);
  expect(hybrid[0].documentId).toBe('shared');
  const lexical = await index.candidates('alice', 'restoreflag', null, model);
  expect(lexical.map(hit => hit.documentId)).toEqual(['shared']);
  await pg.exec(`delete from syncwrite.document_members where document_id='shared';`);
  expect(await index.candidates('alice', 'restoreflag', null, model)).toEqual([]);
});

it('fences old jobs and atomically removes passages and jobs on deletion', async () => {
  await document('target', 'Some indexed text.');
  await index.enqueue('target');
  const old = (await index.claim())!;
  await index.enqueue('target');
  const projection = (await index.projection('target'))!;
  await index.complete(old, { ...projection, title: 'Obsolete' });
  await index.discard(old);
  expect((await index.projection('target'))!.title).toBe('target');
  expect(await index.pending('alice', model)).toBe(true);
  const current = (await index.claim())!;
  expect(current.version).toBeGreaterThan(old.version);
  await pg.exec(`update syncwrite.documents set deleted_at=now() where id='target'`);
  await index.complete(current, projection);
  expect(await index.projection('target')).toBeNull();
  expect((await pg.query('select * from syncwrite.search_passages')).rows).toEqual([]);
  expect((await pg.query('select * from syncwrite.search_jobs')).rows).toEqual([]);
  expect(await index.candidates('alice', 'indexed', embedding(), model)).toEqual([]);
});

it('retains lexical passages through an embedding outage and reuses embeddings after recovery', async () => {
  const snapshot = await document('target', 'Original text.');
  snapshot.text = 'New paragraph about convergence.';
  snapshot.revision = 'r2';
  const embed = vi.fn<SearchEmbeddings['embed']>().mockRejectedValue(new Error('quota'));
  const content = { read: async (id: string) => ({ ...snapshots.get(id)! }) };
  const indexer = new IndexDocument(index, content, { model, embed }, searchFingerprint);
  await index.enqueue('target');
  const job = (await index.claim())!;
  await indexer.run(job);
  expect((await index.candidates('alice', 'convergence', null, model))[0].text).toBe(snapshot.text);
  expect(await index.pending('alice', model)).toBe(true);
  const reconnected = postgresSearchIndex(db);
  expect(await reconnected.claim()).toBeNull(); // Backoff survives a new adapter instance.
  await pg.exec('update syncwrite.search_jobs set available_at=now()');
  embed.mockResolvedValue(embedding());
  await indexer.run((await reconnected.claim())!);
  expect(await index.pending('alice', model)).toBe(false);
  const calls = embed.mock.calls.length;
  snapshot.revision = 'r3'; // Formatting-only revision: reuse the text embeddings.
  await index.enqueue('target');
  await indexer.run((await index.claim())!);
  expect(embed.mock.calls.length).toBe(calls);
  expect((await index.projection('target'))!.revision).toBe('r3');
});

it('reconciles missing projections, changed content and embedding model versions without resetting retries', async () => {
  await document('target', 'Some text.');
  await index.reconcile(model);
  expect(await index.claim()).toBeNull();
  await pg.exec(`update syncwrite.documents set updated_at=now()+interval '1 second' where id='target'`);
  await index.reconcile(model);
  const changed = (await index.claim())!;
  await index.retry(changed);
  await index.reconcile(model);
  expect(await index.claim()).toBeNull();
  await index.discard(changed);
  await index.reconcile('different-model');
  expect((await index.claim())!.documentId).toBe('target');
});

it('does not publish a snapshot changed while its embeddings were being generated', async () => {
  const snapshot = await document('target', 'Original text.');
  snapshot.text = 'New content.';
  const indexer = new IndexDocument(index,
    { read: async () => ({ ...snapshot }) },
    { model, embed: async () => { snapshot.text = 'Changed during embedding.'; return embedding(); } },
    searchFingerprint);
  await index.enqueue('target');
  await indexer.run((await index.claim())!);
  expect((await index.projection('target'))!.chunks[0].text).toBe('Original text.');
  expect(await index.pending('alice', model)).toBe(true);
});

it('rechecks live content and permissions before exposing passages, with an honest lexical fallback', async () => {
  const snapshot = await document('target', 'Indexed evidence.');
  let epoch = 0;
  const require = vi.fn(async () => 'owner' as const);
  const identity = { session: 'session', account: { id: 'alice' } } as AiIdentity;
  const search = new SearchDocuments(index,
    { model, embed: async () => { throw new Error('unavailable'); } },
    { read: async () => ({ ...snapshot }) },
    { account: async () => identity.account, require }, searchFingerprint, () => epoch);
  const result = await search.search(identity, 'evidence');
  expect(result).toMatchObject({ retrieval: 'lexical', degraded: true, indexing_pending: false });
  expect(result.sources[0].revision).toBe('r1');
  snapshot.text = 'Edited live content.';
  expect((await search.search(identity, 'evidence')).sources).toEqual([]);
  expect(await index.pending('alice', model)).toBe(true);
  snapshot.text = 'Indexed evidence.';
  require.mockImplementation(async () => { epoch++; return 'owner'; });
  await expect(search.search(identity, 'evidence')).rejects.toMatchObject({ status: 409 });
});
