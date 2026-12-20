import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { replaceConversation, restoreConversation } from '../../client/src/features/ai/infrastructure/conversationSession';

const key = 'syncwrite:ai:conversation';
const storage = new Map<string, string>();
const BrowserRequest = Request;
const fetchMock = vi.fn<typeof fetch>();
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json' },
});

beforeEach(() => {
  vi.stubGlobal('Request', class extends BrowserRequest {
    constructor(input: RequestInfo | URL, init?: RequestInit) {
      super(typeof input === 'string' ? new URL(input, 'http://localhost') : input, init);
    }
  });
  storage.clear();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('localStorage', {
    getItem: (name: string) => storage.get(name) ?? null,
    setItem: (name: string, value: string) => storage.set(name, value),
    removeItem: (name: string) => storage.delete(name),
  });
});

afterEach(() => vi.unstubAllGlobals());

it('restores the server conversation and stores only its ID', async () => {
  storage.set(key, 'existing');
  const conversation = { id: 'existing', messages: [{ role: 'user', content: 'Private text' }] };
  fetchMock.mockResolvedValueOnce(json(conversation));
  expect(await restoreConversation(new AbortController().signal)).toEqual(conversation);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect((fetchMock.mock.calls[0][0] as Request).url).toBe('http://localhost/ai-api/v1/conversations/existing');
  expect([...storage.values()]).toEqual(['existing']);
});

it('forgets expired history even when creating its replacement fails, then recovers on retry', async () => {
  storage.set(key, 'expired');
  fetchMock.mockResolvedValueOnce(json({ error: 'conversation_not_found' }, 404));
  fetchMock.mockResolvedValueOnce(json({ error: 'service_unavailable' }, 503));
  await expect(restoreConversation(new AbortController().signal)).rejects.toThrow('service_unavailable');
  expect(storage.has(key)).toBe(false);
  fetchMock.mockResolvedValueOnce(json({ id: 'new', messages: [] }));
  expect((await restoreConversation(new AbortController().signal)).id).toBe('new');
  expect((fetchMock.mock.calls[2][0] as Request).url).toBe('http://localhost/ai-api/v1/conversations');
});

it('does not treat permission failures as missing conversations', async () => {
  storage.set(key, 'restricted');
  fetchMock.mockResolvedValueOnce(json({ error: 'document_access_denied' }, 403));
  await expect(restoreConversation(new AbortController().signal)).rejects.toThrow('document_access_denied');
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(storage.get(key)).toBe('restricted');
});

it('does not retain a deleted conversation when replacement fails', async () => {
  storage.set(key, 'deleted');
  fetchMock.mockResolvedValueOnce(json({ deleted: true }));
  fetchMock.mockResolvedValueOnce(json({ error: 'service_unavailable' }, 503));
  await expect(replaceConversation('deleted', new AbortController().signal)).rejects.toThrow('service_unavailable');
  expect(storage.has(key)).toBe(false);
});

it('can clear a conversation that expired before the delete request', async () => {
  storage.set(key, 'expired');
  fetchMock.mockResolvedValueOnce(json({ error: 'conversation_not_found' }, 404));
  fetchMock.mockResolvedValueOnce(json({ id: 'new', messages: [] }));
  expect((await replaceConversation('expired', new AbortController().signal)).id).toBe('new');
  expect(storage.get(key)).toBe('new');
});

it('ignores a late response from an aborted initialization', async () => {
  const abort = new AbortController();
  fetchMock.mockImplementationOnce(async () => {
    abort.abort();
    return json({ id: 'late', messages: [] });
  });
  await expect(restoreConversation(abort.signal)).rejects.toMatchObject({ name: 'AbortError' });
  expect(storage.has(key)).toBe(false);
});
