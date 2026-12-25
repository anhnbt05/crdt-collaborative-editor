import type { SearchIndex } from '../../application/ports/documentSearch';
import type { Database } from '../database/connection';
import { PostgresSearchQueue } from './searchQueue';
import { PostgresSearchProjections } from './searchProjections';
import { searchCandidates, searchPending } from './searchCandidates';

/** Compose PostgreSQL adapters behind the application-owned index contract. */
export function postgresSearchIndex(db: Database): SearchIndex {
  const queue = new PostgresSearchQueue(db);
  const projections = new PostgresSearchProjections(db);
  return {
    candidates: (...args) => searchCandidates(db, ...args),
    pending: (id, model) => searchPending(db, id, model),
    projection: id => projections.get(id),
    complete: (job, projection) => projections.complete(job, projection),
    enqueue: id => queue.enqueue(id),
    reconcile: model => queue.reconcile(model),
    claim: () => queue.claim(),
    retry: job => queue.retry(job),
    discard: job => queue.discard(job),
  };
}
