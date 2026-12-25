import { expect, it, vi } from 'vitest';
import { configuredSearchEmbeddings } from '../../server/src/bootstrap/searchEmbeddings';
import { RemoteSearchEmbeddings } from '../../server/src/infrastructure/ai/remoteEmbeddings';

const token = 'synthetic-service-token-for-tests-only';

it('uses the configured AI origin and service credential with the same vector model stamp', async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
    embedding: { values: Array.from({ length: 768 }, (_, i) => i === 0 ? 2 : 0) },
  }));
  const adapter = new RemoteSearchEmbeddings('https://ai.test', token, undefined, request);
  expect(adapter.model).toBe('gemini-embedding-001:768:paragraph-v1');
  expect((await adapter.embed('Passage', 'document', 'Title'))[0]).toBe(1);
  const [url, options] = request.mock.calls[0];
  expect(url).toBe('https://ai.test/v1/internal/embeddings');
  expect(options).toMatchObject({ method: 'POST', redirect: 'error', headers: { Authorization: `Bearer ${token}` } });
  expect(JSON.parse(options!.body as string)).toEqual({ model: 'gemini-embedding-001', text: 'Passage', task: 'document', title: 'Title' });
  expect(options!.signal).toBeInstanceOf(AbortSignal);
});

it.each(['http://ai.test', 'https://ai.test/path', 'https://user:pass@ai.test', 'https://ai.test?key=secret', ''])('refuses an unsafe origin %s', origin => {
  expect(() => new RemoteSearchEmbeddings(origin, token)).toThrow();
});

it.each(['', 'short', token + '\n', 'x'.repeat(257)])('rejects invalid service credentials', value => {
  expect(() => new RemoteSearchEmbeddings('https://ai.test', value)).toThrow();
});

it.each([Response.json({ embedding: { values: [1] } }), new Response('private upstream data', { status: 503 })])('rejects upstream failures without exposing bodies or retrying', async response => {
  const request = vi.fn<typeof fetch>().mockResolvedValue(response);
  await expect(new RemoteSearchEmbeddings('https://ai.test', token, undefined, request).embed('Question', 'query')).rejects.toThrow(/^embedding_unavailable$/);
  expect(request).toHaveBeenCalledTimes(1);
});

it('selects remote transport without requiring a Google key and keeps direct transport available', () => {
  expect(configuredSearchEmbeddings({ DOCUMENT_SEARCH_ENABLED: 'true', SEARCH_EMBEDDING_SERVICE_URL: 'https://ai.test', SEARCH_EMBEDDING_SERVICE_TOKEN: token })).toBeInstanceOf(RemoteSearchEmbeddings);
  expect(() => configuredSearchEmbeddings({ DOCUMENT_SEARCH_ENABLED: 'true', SEARCH_EMBEDDING_SERVICE_URL: 'https://ai.test' })).toThrow();
  expect(configuredSearchEmbeddings({ DOCUMENT_SEARCH_ENABLED: 'true', SEARCH_EMBEDDING_API_KEY: 'synthetic' })!.model).toBe('gemini-embedding-001:768:paragraph-v1');
  expect(configuredSearchEmbeddings({})).toBeUndefined();
});
