import type {
  SearchContent, SearchEmbeddings, SearchFingerprint, SearchIndex,
} from '../ports/documentSearch';
import type { IndexJob, SearchChunk } from '../../domain/hybridDocumentSearch';
import { searchChunks } from '../../domain/searchChunks';

/** Build one projection, reusing unchanged embeddings and rejecting obsolete captures. */
export class IndexDocument {
  constructor(
    private readonly index: SearchIndex,
    private readonly content: SearchContent,
    private readonly embeddings: SearchEmbeddings,
    private readonly fingerprint: SearchFingerprint,
  ) {}

  async run(job: IndexJob): Promise<void> {
    const document = await this.content.read(job.documentId);
    const hash = this.fingerprint(document);
    const previous = await this.index.projection(document.id);
    const reusable = new Map(
      previous?.model === this.embeddings.model && previous.title === document.title
        ? previous.chunks.map(chunk => [chunk.text, chunk.embedding] as const) : [],
    );
    const chunks: SearchChunk[] = [];
    let failed = false;
    for (const chunk of searchChunks(document.text)) {
      let embedding = reusable.get(chunk.text) ?? null;
      if (!embedding && !failed) {
        try {
          embedding = await this.embeddings.embed(chunk.text, 'document', document.title);
          reusable.set(chunk.text, embedding);
        } catch {
          failed = true;
        }
      }
      chunks.push({ ...chunk, embedding });
    }
    const current = await this.content.read(document.id);
    if (this.fingerprint(current) !== hash) {
      await this.index.enqueue(document.id);
      return;
    }
    await this.index.complete(job, {
      documentId: document.id, title: document.title, revision: current.revision,
      contentHash: hash, model: this.embeddings.model, chunks,
    });
    if (failed) await this.index.retry(job);
    else await this.index.discard(job);
  }
}
