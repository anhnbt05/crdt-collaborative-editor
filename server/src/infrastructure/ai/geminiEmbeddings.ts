import type { SearchEmbeddings } from '../../application/ports/documentSearch';

/** The provider credential and transport stay outside document search use cases. */
export class GeminiSearchEmbeddings implements SearchEmbeddings {
  readonly model: string;

  constructor(
    private readonly apiKey: string,
    private readonly providerModel = 'gemini-embedding-001',
    private readonly request: typeof fetch = fetch,
  ) {
    if (!/^[a-zA-Z0-9._-]+$/.test(providerModel)) throw new Error('Invalid embedding model');
    this.model = `${providerModel}:768:paragraph-v1`;
  }

  async embed(text: string, task: 'document' | 'query', title?: string): Promise<number[]> {
    try {
      const response = await this.request(
        `https://generativelanguage.googleapis.com/v1beta/models/${this.providerModel}:embedContent`,
        {
          method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8_000),
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': this.apiKey },
          body: JSON.stringify({
            model: `models/${this.providerModel}`, content: { parts: [{ text }] },
            taskType: task === 'query' ? 'RETRIEVAL_QUERY' : 'RETRIEVAL_DOCUMENT',
            outputDimensionality: 768,
            ...(task === 'document' && title ? { title } : {}),
          }),
        },
      );
      if (!response.ok) throw new Error();
      const payload = await response.json() as { embedding?: { values?: unknown } };
      const values = payload.embedding?.values;
      if (!Array.isArray(values) || values.length !== 768 ||
          !values.every(value => typeof value === 'number' && Number.isFinite(value))) throw new Error();
      const norm = Math.hypot(...values as number[]);
      if (!Number.isFinite(norm) || norm === 0) throw new Error();
      return (values as number[]).map(value => value / norm);
    } catch {
      // Provider bodies and URLs may contain sensitive data. Never propagate them.
      throw new Error('embedding_unavailable');
    }
  }
}
