import { afterEach, expect, it, vi } from 'vitest';
import { httpClient } from '../../client/src/shared/http/httpClient';
import { createQueryClient } from '../../client/src/shared/query/queryClient';

afterEach(() => vi.unstubAllGlobals());

it('preserves HTTP error bodies and never retries a write', async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValue(new Response(
    JSON.stringify({ applied: true, error: 'restore-applied-history-unavailable' }),
    { status: 503 },
  ));
  vi.stubGlobal('fetch', request);
  const response = await httpClient('https://example.test/restore', { method: 'POST', json: { id: 'one' } });
  expect(response.status).toBe(503);
  expect(await response.json()).toMatchObject({ applied: true });
  expect(request).toHaveBeenCalledTimes(1);
  const sent = request.mock.calls[0][0] as Request;
  expect(sent.credentials).toBe('same-origin');
  expect(sent.cache).toBe('no-store');
});

it('does not retry an uncertain network failure', async () => {
  const failure = new TypeError('connection reset after write');
  const request = vi.fn<typeof fetch>().mockRejectedValue(failure);
  vi.stubGlobal('fetch', request);
  await expect(httpClient('https://example.test/messages', { method: 'POST' })).rejects.toBe(failure);
  expect(request).toHaveBeenCalledTimes(1);
});

it('shares simultaneous reads and discards a canceled late result', async () => {
  const client = createQueryClient();
  try {
    const read = vi.fn(async () => 'snapshot');
    const options = { queryKey: ['one'], queryFn: read };
    expect(await Promise.all([client.fetchQuery(options), client.fetchQuery(options)])).toEqual(['snapshot', 'snapshot']);
    expect(read).toHaveBeenCalledTimes(1);
    let finish!: (value: string) => void;
    let signal!: AbortSignal;
    const result = client.fetchQuery({
      queryKey: ['late'],
      queryFn: (context) => {
        signal = context.signal;
        return new Promise<string>((resolve) => { finish = resolve; });
      },
    }).catch(() => undefined);
    await client.cancelQueries({ queryKey: ['late'] });
    finish('stale');
    await result;
    expect(signal.aborted).toBe(true);
    expect(client.getQueryData(['late'])).toBeUndefined();
  } finally {
    client.clear();
  }
});

it('never replays a failed mutation', async () => {
  const client = createQueryClient();
  try {
    const mutationFn = vi.fn(async () => { throw new Error('result unknown'); });
    const mutation = client.getMutationCache().build(client, { mutationFn });
    await expect(mutation.execute(undefined)).rejects.toThrow('result unknown');
    expect(mutationFn).toHaveBeenCalledTimes(1);
  } finally {
    client.clear();
  }
});
