import type { SearchIndex, SearchLifecycle } from '../../application/ports/documentSearch';
import type { IndexDocument } from '../../application/services/indexDocument';
import { DocumentDeletedError } from '../../../../shared/documentAdmin';
import { RequestError } from '../../domain/requestError';

/** One bounded worker matches the repository's single-writer collaboration topology. */
export class SearchWorker implements SearchLifecycle {
  private timer?: ReturnType<typeof setTimeout>;
  private running?: Promise<void>;
  private readonly changes = new Set<string>();
  private closed = false;
  private nextReconciliation = 0;

  constructor(
    private readonly index: SearchIndex,
    private readonly indexer: Pick<IndexDocument, 'run'>,
    private readonly model: string,
    private readonly report: () => void = () => console.error('[search] indexing deferred'),
  ) {}

  changed(id: string) {
    if (!this.closed) this.changes.add(id);
  }

  start() {
    if (!this.closed && !this.timer && !this.running) this.schedule(0);
  }

  private schedule(delay: number) {
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.running = this.tick().catch(() => this.report()).finally(() => {
        this.running = undefined;
        if (!this.closed) this.schedule(1000);
      });
    }, delay);
    this.timer.unref();
  }

  private async tick() {
    for (const id of [...this.changes]) {
      this.changes.delete(id);
      try {
        await this.index.enqueue(id);
      } catch (error) {
        this.changes.add(id);
        throw error;
      }
    }
    if (Date.now() >= this.nextReconciliation) {
      await this.index.reconcile(this.model);
      this.nextReconciliation = Date.now() + 60_000;
    }
    const job = await this.index.claim();
    if (!job) return;
    try {
      await this.indexer.run(job);
    } catch (error) {
      if (error instanceof DocumentDeletedError ||
          (error instanceof RequestError && [404, 410, 413].includes(error.status))) {
        await this.index.discard(job);
        return;
      }
      await this.index.retry(job);
      this.report();
    }
  }

  async close() {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    await this.running;
    // Flush coalesced changes; durable jobs resume after restart.
    for (const id of this.changes) await this.index.enqueue(id);
    this.changes.clear();
  }
}
