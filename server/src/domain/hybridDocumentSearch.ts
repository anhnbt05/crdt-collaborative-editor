/** Search projections are disposable; document content and permissions remain authoritative. */
export interface SearchChunk {
  start: number;
  text: string;
  embedding: number[] | null;
}

export interface SearchProjection {
  documentId: string;
  title: string;
  revision: string;
  contentHash: string;
  model: string;
  chunks: SearchChunk[];
}

export interface SearchCandidate extends Omit<SearchChunk, 'embedding'> {
  documentId: string;
  contentHash: string;
  title: string;
}

export interface SearchSource {
  document_id: string;
  title: string;
  revision: string;
  start: number;
  text: string;
}

export interface DocumentSearchResult {
  sources: SearchSource[];
  coverage: 'indexed_accessible_documents';
  retrieval: 'hybrid' | 'lexical';
  degraded: boolean;
  indexing_pending: boolean;
}

export interface IndexJob {
  documentId: string;
  version: number;
  attempts: number;
}
