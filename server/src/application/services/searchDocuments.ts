import type { AccessService } from '../ports/access';
import type { AiIdentity } from '../ports/ai';
import type {
  DocumentSearchApplication, SearchContent, SearchEmbeddings, SearchFingerprint, SearchIndex,
} from '../ports/documentSearch';
import type { DocumentSearchResult, SearchSource } from '../../domain/hybridDocumentSearch';
import { RequestError } from '../../domain/requestError';
import { DocumentDeletedError } from '../../../../shared/documentAdmin';

/** Authorize and validate live content before returning any indexed passage to the model. */
export class SearchDocuments implements DocumentSearchApplication {
  constructor(
    private readonly index: Pick<SearchIndex, 'candidates' | 'pending' | 'enqueue'>,
    private readonly embeddings: SearchEmbeddings,
    private readonly content: SearchContent,
    private readonly access: Pick<AccessService, 'require' | 'account'>,
    private readonly fingerprint: SearchFingerprint,
    private readonly accessRevision: () => number,
  ) {}

  async search(identity: AiIdentity, query: string): Promise<DocumentSearchResult> {
    const epoch = this.accessRevision();
    if ((await this.access.account(identity.session))?.id !== identity.account.id)
      throw new RequestError(401, 'authentication_required');
    let vector: number[] | null = null;
    try {
      vector = await this.embeddings.embed(query, 'query');
    } catch {
      // Lexical results remain useful; report the degraded mode explicitly.
    }
    const candidates = await this.index.candidates(identity.account.id, query, vector, this.embeddings.model);
    const pending = await this.index.pending(identity.account.id, this.embeddings.model);
    const sources: SearchSource[] = [];
    const snapshots = new Map<string, Awaited<ReturnType<SearchContent['read']>>>();
    let stale = false;
    for (const candidate of candidates) {
      try {
        let document = snapshots.get(candidate.documentId);
        if (!document) {
          await this.access.require(candidate.documentId, identity.session, 'read');
          document = await this.content.read(candidate.documentId);
          snapshots.set(candidate.documentId, document);
        }
        if (this.fingerprint(document) !== candidate.contentHash ||
            document.text.slice(candidate.start, candidate.start + candidate.text.length) !== candidate.text) {
          stale = true;
          await this.index.enqueue(candidate.documentId);
          continue;
        }
        await this.access.require(candidate.documentId, identity.session, 'read');
        sources.push({
          document_id: document.id, title: document.title, revision: document.revision,
          start: candidate.start, text: candidate.text,
        });
        if (sources.length === 5) break;
      } catch (error) {
        if (error instanceof DocumentDeletedError) continue;
        if (error instanceof RequestError && [403, 404, 410].includes(error.status)) continue;
        throw error;
      }
    }
    if (epoch !== this.accessRevision()) throw new RequestError(409, 'document_access_changed');
    return {
      sources, coverage: 'indexed_accessible_documents',
      retrieval: vector ? 'hybrid' : 'lexical', degraded: !vector,
      indexing_pending: pending || stale,
    };
  }
}
