import { expect, it, vi } from 'vitest';
import { searchChunks } from '../../server/src/domain/searchChunks';
import { GeminiSearchEmbeddings } from '../../server/src/infrastructure/ai/geminiEmbeddings';
import * as Y from 'yjs';
import { StoredSearchDocuments } from '../../server/src/infrastructure/ai/storedSearchDocuments';
import { changeAiDocument } from '../../server/src/infrastructure/ai/documentText';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

it('requires explicit maintenance execution before using configured credentials', () => {
  const sentinel = 'credential-not-for-network-test';
  const command = fileURLToPath(new URL('../../server/src/tools/backfillDocumentSearch.ts', import.meta.url));
  const result = spawnSync(process.execPath, ['--import', 'tsx', command], {
    encoding: 'utf8', timeout: 10_000,
    env: { ...process.env, DATABASE_URL: sentinel, SEARCH_EMBEDDING_API_KEY: sentinel },
  });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('Document search backfill failed');
  expect(result.stdout + result.stderr).not.toContain(sentinel);
});

it('reads saved search content without changing source bytes and never invents missing documents', async () => {
  const document = new Y.Doc();
  changeAiDocument(document, { title: 'Report', append_text: 'Saved evidence.' });
  const update = Y.encodeStateAsUpdate(document);
  document.destroy();
  const original = update.slice();
  const loadRecord = vi.fn(async () => ({ update, restoreGeneration: 2 }));
  const validate = vi.fn();
  const reader = new StoredSearchDocuments({ loadRecord }, validate);
  expect(await reader.read('doc')).toMatchObject({ id: 'doc', title: 'Report', text: 'Saved evidence.' });
  expect(update).toEqual(original);
  expect(validate).toHaveBeenCalledTimes(2);
  const missing = new StoredSearchDocuments({ loadRecord: async () => undefined }, () => {});
  await expect(missing.read('missing')).rejects.toMatchObject({ status: 404 });
});

it('chunks paragraphs with bounded overlap, exact offsets and no lost Unicode text', () => {
  const text = '\n  Heading\n' + ('Tiếng Việt 😀 câu văn.\n'.repeat(200)) + 'Final paragraph';
  const chunks = searchChunks(text);
  expect(chunks.length).toBeGreaterThan(1);
  let covered = 0;
  for (const chunk of chunks) {
    expect(chunk.text.length).toBeLessThanOrEqual(1200);
    expect(text.slice(chunk.start, chunk.start + chunk.text.length)).toBe(chunk.text);
    expect(text.slice(covered, chunk.start).trim()).toBe('');
    expect(chunk.text).not.toMatch(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/u);
    covered = chunk.start + chunk.text.length;
  }
  expect(covered).toBe(text.length);
  expect(searchChunks('  \n ')).toEqual([]);
});

it('sends retrieval-specific embedding tasks and normalizes the configured dimensionality', async () => {
  const values = Array.from({ length: 768 }, (_, index) => index === 0 ? 2 : 0);
  const request = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ embedding: { values } }));
  const provider = new GeminiSearchEmbeddings('secret', 'gemini-embedding-001', request);
  expect((await provider.embed('Passage', 'document', 'Report'))[0]).toBe(1);
  expect(JSON.parse(request.mock.calls[0][1]!.body as string)).toMatchObject({
    taskType: 'RETRIEVAL_DOCUMENT', title: 'Report', outputDimensionality: 768,
  });
  await provider.embed('Question', 'query');
  expect(JSON.parse(request.mock.calls[1][1]!.body as string)).toMatchObject({ taskType: 'RETRIEVAL_QUERY' });
  expect(JSON.parse(request.mock.calls[1][1]!.body as string)).not.toHaveProperty('title');
  expect(request.mock.calls[0][0]).not.toContain('secret');
  expect(request.mock.calls[0][1]!.redirect).toBe('error');
});

it.each([
  { embedding: { values: [1, 2] } },
  { embedding: { values: Array(768).fill(0) } },
  { embedding: { values: Array(768).fill('invalid') } },
])('rejects malformed or unusable embedding responses', async payload => {
  const provider = new GeminiSearchEmbeddings('secret', undefined, async () => Response.json(payload));
  await expect(provider.embed('Question', 'query')).rejects.toThrow('embedding_unavailable');
});

it('sanitizes provider errors and never follows provider redirects', async () => {
  const provider = new GeminiSearchEmbeddings('secret', undefined,
    async () => { throw new Error('Private source and secret'); });
  await expect(provider.embed('Question', 'query')).rejects.toThrow(/^embedding_unavailable$/);
});
