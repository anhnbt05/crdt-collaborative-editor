import type { SearchEmbeddings } from '../../application/ports/documentSearch';
import { aiEndpoint } from './aiEndpoint';
import { embeddingVector } from './embeddingVector';

/** Keep indexing/ACLs on Node while the configured AI service calls the provider. */
export class RemoteSearchEmbeddings implements SearchEmbeddings {
  readonly model: string;
  private readonly url: string;

  constructor(
    origin: string,
    private readonly token: string,
    private readonly providerModel = 'gemini-embedding-001',
    private readonly request: typeof fetch = fetch,
  ) {
    if (!/^[\x21-\x7e]{32,256}$/.test(token)) throw new Error('Invalid embedding service token');
    if (!/^[a-zA-Z0-9._-]+$/.test(providerModel)) throw new Error('Invalid embedding model');
    const endpoint = aiEndpoint(origin);
    if (!endpoint) throw new Error('Embedding service origin is required');
    this.url = `${endpoint}/v1/internal/embeddings`;
    this.model = `${providerModel}:768:paragraph-v1`;
  }

  async embed(text: string, task: 'document' | 'query', title?: string): Promise<number[]> {
    try {
      const response = await this.request(this.url, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.token}` },
        body: JSON.stringify({ model: this.providerModel, text, task, ...(title ? { title } : {}) }),
      });
      if (!response.ok) throw new Error();
      return embeddingVector(await response.json());
    } catch {
      throw new Error('embedding_unavailable');
    }
  }
}
