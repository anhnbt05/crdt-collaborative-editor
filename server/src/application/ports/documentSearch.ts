import type { AiIdentity } from './ai';
import type { AiDocumentContent, AiDocumentSnapshot } from './aiDocuments';
import type {
  DocumentSearchResult,
  IndexJob,
  SearchCandidate,
  SearchProjection,
} from '../../domain/hybridDocumentSearch';

export interface SearchEmbeddings {
  readonly model: string;
  embed(text: string, task: 'document' | 'query', title?: string): Promise<number[]>;
}

export interface SearchIndex {
  candidates(userId: string, query: string, vector: number[] | null, model: string): Promise<SearchCandidate[]>;
  pending(userId: string, model: string): Promise<boolean>;
  projection(id: string): Promise<SearchProjection | null>;
  enqueue(id: string): Promise<void>;
  reconcile(model: string): Promise<void>;
  claim(): Promise<IndexJob | null>;
  complete(job: IndexJob, projection: SearchProjection): Promise<void>;
  retry(job: IndexJob): Promise<void>;
  discard(job: IndexJob): Promise<void>;
}

export interface DocumentSearchApplication {
  search(identity: AiIdentity, query: string): Promise<DocumentSearchResult>;
}

export interface SearchLifecycle {
  changed(id: string): void;
  start(): void;
  close(): Promise<void>;
}

export type SearchFingerprint = (document: Pick<AiDocumentSnapshot, 'title' | 'text'>) => string;
export type SearchContent = Pick<AiDocumentContent, 'read'>;

/** Constructed by the composition root after the live-document adapter exists. */
export interface HybridDocumentSearchFactory {
  (content: SearchContent, accessRevision: () => number, indexingContent: SearchContent): {
    application: DocumentSearchApplication;
    lifecycle: SearchLifecycle;
  };
}
