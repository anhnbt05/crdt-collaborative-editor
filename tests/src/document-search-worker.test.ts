import { afterEach, expect, it, vi } from 'vitest';
import { SearchWorker } from '../../server/src/infrastructure/ai/searchWorker';
import type { SearchIndex } from '../../server/src/application/ports/documentSearch';
import { RequestError } from '../../server/src/domain/requestError';

afterEach(() => vi.useRealTimers());

function fixture() {
  vi.useFakeTimers();
  const index: SearchIndex = {
    enqueue: vi.fn(async () => {}), reconcile: vi.fn(async () => {}),
    claim: vi.fn(async () => null), retry: vi.fn(async () => {}),
    discard: vi.fn(async () => {}), complete: vi.fn(async () => {}),
    candidates: vi.fn(async () => []), pending: vi.fn(async () => false),
    projection: vi.fn(async () => null),
  };
  const indexer = { run: vi.fn(async () => {}) };
  const report = vi.fn();
  return { index, indexer, report, worker: new SearchWorker(index, indexer, 'model', report) };
}

it('coalesces document changes and flushes durable notices when closed', async () => {
  const f = fixture();
  f.worker.changed('doc');
  f.worker.changed('doc');
  f.worker.start();
  await vi.advanceTimersByTimeAsync(0);
  expect(f.index.enqueue).toHaveBeenCalledExactlyOnceWith('doc');
  expect(f.index.reconcile).toHaveBeenCalledExactlyOnceWith('model');
  f.worker.changed('second');
  await f.worker.close();
  expect(f.index.enqueue).toHaveBeenLastCalledWith('second');
  await vi.advanceTimersByTimeAsync(60_000);
  expect(f.index.claim).toHaveBeenCalledOnce();
});

it('retains a notice when persisting its job fails and retries it on the next tick', async () => {
  const f = fixture();
  vi.mocked(f.index.enqueue).mockRejectedValueOnce(new Error('database unavailable'));
  f.worker.changed('doc');
  f.worker.start();
  await vi.advanceTimersByTimeAsync(0);
  expect(f.report).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(1000);
  expect(f.index.enqueue).toHaveBeenCalledTimes(2);
  expect(f.index.claim).toHaveBeenCalledOnce();
  await f.worker.close();
});

it('backs off a failed job and discards documents outside the supported read contract', async () => {
  const f = fixture();
  const job = { documentId: 'doc', version: 1, attempts: 0 };
  vi.mocked(f.index.claim).mockResolvedValue(job);
  f.indexer.run.mockRejectedValueOnce(new Error('temporary failure'))
    .mockRejectedValueOnce(new RequestError(413, 'document_too_large'));
  f.worker.start();
  await vi.advanceTimersByTimeAsync(0);
  expect(f.index.retry).toHaveBeenCalledExactlyOnceWith(job);
  await vi.advanceTimersByTimeAsync(1000);
  expect(f.index.discard).toHaveBeenCalledExactlyOnceWith(job);
  expect(f.report).toHaveBeenCalledOnce();
  await f.worker.close();
});

it('waits for an in-flight document and persists changes received while it runs', async () => {
  const f = fixture();
  let finish!: () => void;
  const inFlight = new Promise<void>(resolve => { finish = resolve; });
  vi.mocked(f.index.claim).mockResolvedValueOnce({ documentId: 'doc', version: 1, attempts: 0 });
  f.indexer.run.mockReturnValueOnce(inFlight);
  f.worker.start();
  await vi.advanceTimersByTimeAsync(0);
  f.worker.changed('changed-during-indexing');
  let closed = false;
  const closing = f.worker.close().then(() => { closed = true; });
  await Promise.resolve();
  expect(closed).toBe(false);
  finish();
  await closing;
  expect(f.index.enqueue).toHaveBeenCalledWith('changed-during-indexing');
  expect(closed).toBe(true);
});
