import { sql } from 'drizzle-orm';
import { check, customType, index, integer, primaryKey, text, timestamp, vector } from 'drizzle-orm/pg-core';
import { appSchema, documents } from './schema';

const tsvector = customType<{ data: string }>({ dataType: () => 'tsvector' });

export const searchDocuments = appSchema.table('search_documents', {
  documentId: text('document_id').primaryKey().references(() => documents.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  revision: text('revision').notNull(),
  contentHash: text('content_hash').notNull(),
  model: text('model').notNull(),
  indexedAt: timestamp('indexed_at', { withTimezone: true }).notNull().defaultNow(),
});

export const searchPassages = appSchema.table('search_passages', {
  documentId: text('document_id').notNull().references(() => searchDocuments.documentId, { onDelete: 'cascade' }),
  start: integer('start_offset').notNull(),
  title: text('title').notNull(),
  content: text('content').notNull(),
  embedding: vector('embedding', { dimensions: 768 }),
  terms: tsvector('terms').notNull().generatedAlwaysAs(
    sql`setweight(to_tsvector('simple'::regconfig, title), 'A') || setweight(to_tsvector('simple'::regconfig, content), 'B')`,
  ),
}, t => [
  primaryKey({ columns: [t.documentId, t.start] }),
  index('search_passages_terms').using('gin', t.terms),
  check('search_passages_start', sql`${t.start} >= 0`),
]);

export const searchJobs = appSchema.table('search_jobs', {
  documentId: text('document_id').primaryKey().references(() => documents.id, { onDelete: 'cascade' }),
  version: integer('version').notNull().default(1),
  attempts: integer('attempts').notNull().default(0),
  availableAt: timestamp('available_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [
  index('search_jobs_available').on(t.availableAt),
  check('search_jobs_version', sql`${t.version} > 0`),
  check('search_jobs_attempts', sql`${t.attempts} >= 0`),
]);
