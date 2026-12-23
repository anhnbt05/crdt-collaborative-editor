import type { HistoryRuntime } from '../ports/historyDocuments';
import type { HistoryStore } from '../ports/historyStore';
import type { HistoryEntry } from '../../domain/history';
import { DocumentPersistence } from '../ports/documentPersistence';
import {
  BASELINE_CONTRACT,
  CURRENT_CONTRACT,
  CollaborationContract,
  readContract,
  requireContract,
  upgradeStoredContract,
  RestoreGenerationError,
} from '../../../../shared/compatibility';
import type {
  ComparisonSource,
  HistoryComparison,
} from '../../../../shared/historyComparison';
import { HistoryComparisonError } from '../../domain/historyErrors';
import { DocumentDeletedError } from '../../../../shared/documentAdmin';

export class RestoreConflict extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

export class RestoreWriteError extends Error {
  constructor(readonly applied: boolean) {
    super(
      applied ? 'restore-applied-history-unavailable' : 'restore-save-failed',
    );
  }
}

export class VersionHistoryService<Document> {
  private readonly observedHashes = new Map<string, string>();
  private readonly pendingAuthors = new Map<string, Set<string>>();
  private readonly documentTasks = new Map<string, Promise<void>>();
  private readonly checkpoints = new Map<
    string,
    { hash: string; token: string }
  >();
  private readonly generations = new Map<string, number>();
  private readonly restoring = new Map<string, Promise<void>>();
  private readonly retired = new Set<string>();

  async ready(name: string): Promise<void> {
    await this.restoring.get(name);
  }

  async generation(name: string): Promise<number> {
    await this.ready(name);
    if (!this.generations.has(name)) {
      const stored = await this.persistence.loadRecord(name);
      if (!this.generations.has(name))
        this.generations.set(name, stored?.restoreGeneration ?? 0);
    }
    return this.generations.get(name)!;
  }

  requireGeneration(name: string, generation: number): void {
    if (generation !== this.generations.get(name))
      throw new RestoreGenerationError();
  }

  isRestoring(name: string): boolean {
    return this.restoring.has(name);
  }

  private checkpoint(name: string, document: Document): string {
    const hash = this.runtime.documents.contentHash(document);
    if (this.checkpoints.get(name)?.hash !== hash)
      this.checkpoints.set(name, { hash, token: this.runtime.newToken() });
    return this.checkpoints.get(name)!.token;
  }

  private requireCheckpoint(
    name: string,
    document: Document,
    precondition: unknown,
  ): void {
    if (typeof precondition !== 'string' || !precondition)
      throw new RestoreConflict('missing-or-invalid-precondition');
    if (precondition !== this.checkpoint(name, document))
      throw new RestoreConflict('stale-preview');
  }

  constructor(
    private readonly persistence: DocumentPersistence,
    private readonly history: HistoryStore,
    private readonly runtime: HistoryRuntime<Document>,
    private readonly contractFor: (
      name: string,
    ) => Readonly<CollaborationContract> = () => CURRENT_CONTRACT,
    private readonly restorePhase: (
      name: string,
      phase: 'prepare' | 'commit' | 'finish',
    ) => void = () => {},
  ) {}

  private async serialize<T>(name: string, task: () => Promise<T>): Promise<T> {
    const previous = this.documentTasks.get(name);
    const current = (async () => {
      await previous;
      return task();
    })();
    const settled = current.then(
      () => undefined,
      () => undefined,
    );
    this.documentTasks.set(name, settled);
    try {
      return await current;
    } finally {
      if (this.documentTasks.get(name) === settled)
        this.documentTasks.delete(name);
    }
  }

  async withExclusiveDocument<T>(
    name: string,
    task: () => Promise<T>,
  ): Promise<T> {
    return this.serialize(name, async () => {
      if (this.retired.has(name)) throw new DocumentDeletedError();
      await this.ready(name);
      return task();
    });
  }

  async load(name: string, document: Document): Promise<void> {
    if (this.retired.has(name)) throw new DocumentDeletedError();
    await this.ready(name);
    const stored = await this.persistence.loadRecord(name);
    if (stored) this.runtime.documents.apply(document, stored.update);
    this.generations.set(name, stored?.restoreGeneration ?? 0);
    this.observedHashes.set(name, this.runtime.documents.contentHash(document));
    // Hocuspocus hooks run asynchronously; capture even edit-then-undo transactions immediately.
    this.runtime.documents.observeTransactions(document, () => {
      this.checkpoint(name, document);
    });
  }

  observe(name: string, document: Document, userId: unknown): void {
    this.checkpoint(name, document);
    const hash = this.runtime.documents.contentHash(document);
    if (hash === this.observedHashes.get(name)) return;
    this.observedHashes.set(name, hash);
    if (typeof userId === 'string' && userId) {
      const authors = this.pendingAuthors.get(name) ?? new Set<string>();
      authors.add(userId);
      this.pendingAuthors.set(name, authors);
    }
  }

  async save(name: string, document: Document): Promise<number> {
    return this.serialize(name, async () => {
      if (this.retired.has(name)) return 0;
      this.contractFor(name);
      const generation = await this.generation(name);
      const state = this.runtime.documents.encode(document);
      const hash = this.runtime.documents.contentHash(document);
      const authors = this.pendingAuthors.get(name) ?? new Set<string>();
      this.pendingAuthors.set(name, new Set());
      try {
        await this.persistence.store(name, state, generation);
        if (
          this.runtime.documents.hasContent(document) ||
          (await this.history.list(name)).length > 0
        ) {
          await this.history.record({
            docName: name,
            update: state,
            contentHash: hash,
            authorIds: [...authors],
            contract: this.contractFor(name),
          });
        }
      } catch (error) {
        const pending = this.pendingAuthors.get(name) ?? new Set<string>();
        authors.forEach((id) => pending.add(id));
        this.pendingAuthors.set(name, pending);
        throw error;
      }
      return state.byteLength;
    });
  }

  /** Fence queued saves/restores and wait for an already-running write before purging files. */
  async retire(name: string, purge: () => Promise<void>): Promise<void> {
    this.retired.add(name);
    await this.serialize(name, async () => {
      await purge();
      this.observedHashes.delete(name);
      this.pendingAuthors.delete(name);
      this.checkpoints.delete(name);
      this.generations.delete(name);
    });
  }

  async list(
    name: string,
    activeDocument?: Document,
  ): Promise<
    Array<
      Omit<HistoryEntry, 'contentHash' | 'authorIds'> & { authors: string[] }
    >
  > {
    const entries = await this.history.list(name);
    const document = activeDocument ?? this.runtime.documents.create();
    try {
      if (!activeDocument) {
        const stored = await this.persistence.load(name);
        if (stored) this.runtime.documents.apply(document, stored);
      }
      return entries.map(
        ({
          id,
          docName,
          timestamp,
          size,
          kind,
          authorIds,
          name,
          pinned,
          metadataVersion,
        }) => ({
          id,
          docName,
          timestamp,
          size,
          kind,
          name,
          pinned,
          metadataVersion,
          authors: this.runtime.documents.authorNames(document, authorIds),
        }),
      );
    } finally {
      if (!activeDocument) this.runtime.documents.destroy(document);
    }
  }

  async updateMetadata(
    name: string,
    id: string,
    input: Record<string, unknown>,
  ) {
    return this.serialize(name, async () => {
      if (this.retired.has(name)) throw new DocumentDeletedError();
      this.contractFor(name);
      const result = await this.history.updateMetadata(name, id, input);
      return {
        ...result,
        entry: result.entry
          ? {
              id: result.entry.id,
              name: result.entry.name,
              pinned: result.entry.pinned,
              metadataVersion: result.entry.metadataVersion,
            }
          : null,
      };
    });
  }

  async preview(
    name: string,
    id: string,
    activeDocument?: Document,
  ): Promise<{
    found: boolean;
    html?: string;
    fontId?: string;
    precondition?: string;
  }> {
    await this.ready(name);
    const update = await this.history.getUpdate(name, id);
    if (!update) return { found: false };
    const document = activeDocument ?? this.runtime.documents.create();
    try {
      if (!activeDocument) {
        const stored = await this.persistence.load(name);
        if (stored) this.runtime.documents.apply(document, stored);
      }
      return {
        found: true,
        ...this.runtime.documents.preview(update),
        precondition: this.checkpoint(name, document),
      };
    } finally {
      if (!activeDocument) this.runtime.documents.destroy(document);
    }
  }

  private async readLive<T>(
    name: string,
    getDocument: () => Document | undefined,
    read: (document: Document) => T,
  ): Promise<T> {
    await this.ready(name);
    const active = getDocument();
    if (active) return read(active);
    const generation = this.generations.get(name);
    const stored = await this.persistence.load(name);
    await this.ready(name);
    // A collaborator may have opened the document while disk I/O was pending.
    const opened = getDocument();
    if (opened) return read(opened);
    if (generation !== this.generations.get(name))
      return this.readLive(name, getDocument, read);
    const document = this.runtime.documents.create();
    try {
      if (stored) this.runtime.documents.apply(document, stored);
      return read(document);
    } finally {
      this.runtime.documents.destroy(document);
    }
  }

  async revision(
    name: string,
    getDocument: () => Document | undefined,
  ): Promise<{ revision: string }> {
    return this.readLive(name, getDocument, (document) => ({
      revision: this.runtime.documents.contentHash(document),
    }));
  }

  async compare(
    name: string,
    from: string,
    to: string,
    getDocument: () => Document | undefined,
  ): Promise<HistoryComparison> {
    if (!from || !to || (from === 'live' && to === 'live'))
      throw new HistoryComparisonError('invalid-sources');
    const entries = await this.history.list(name);
    const snapshots = new Map<
      string,
      { update: Uint8Array; entry: HistoryEntry }
    >();
    for (const id of new Set([from, to].filter((value) => value !== 'live'))) {
      const entry = entries.find((item) => item.id === id);
      if (!entry) throw new HistoryComparisonError('snapshot-not-found');
      const contract = readContract(entry.contract ?? BASELINE_CONTRACT);
      requireContract(
        contract ? upgradeStoredContract(contract) : null,
        this.contractFor(name),
      );
      const update = await this.history.getUpdate(name, id);
      if (!update) throw new HistoryComparisonError('snapshot-not-found');
      snapshots.set(id, { update, entry });
    }
    return this.readLive(name, getDocument, (document) => {
      const timestamp = Date.now();
      const live =
        from === 'live' || to === 'live'
          ? this.runtime.documents.encode(document)
          : null;
      const source = (
        id: string,
      ): { metadata: ComparisonSource; update: Uint8Array } => {
        if (id === 'live')
          return {
            metadata: {
              id,
              timestamp,
              authors: [],
              fontId: this.runtime.documents.fontId(document),
            },
            update: live!,
          };
        const { update, entry } = snapshots.get(id)!;
        return {
          metadata: {
            id,
            timestamp: entry.timestamp,
            authors: this.runtime.documents.authorNames(
              document,
              entry.authorIds,
            ),
            fontId: this.runtime.documents.preview(update).fontId,
            name: entry.name,
            pinned: entry.pinned,
          },
          update,
        };
      };
      const left = source(from);
      const right = source(to);
      return {
        from: left.metadata,
        to: right.metadata,
        ...this.runtime.documents.compare(left.update, right.update),
        liveRevision: live
          ? this.runtime.documents.contentHash(document)
          : null,
      };
    });
  }

  async restore(
    name: string,
    id: string,
    document: Document | undefined,
    userId: string,
    clientContract: CollaborationContract | null,
    precondition?: unknown,
  ): Promise<number | undefined> {
    return this.serialize(name, async () => {
      if (this.retired.has(name)) throw new DocumentDeletedError();
      requireContract(clientContract, this.contractFor(name));
      const entry = (await this.history.list(name)).find(
        (item) => item.id === id,
      );
      const snapshotContract = readContract(
        entry?.contract ?? BASELINE_CONTRACT,
      );
      if (entry)
        requireContract(
          snapshotContract ? upgradeStoredContract(snapshotContract) : null,
          this.contractFor(name),
        );
      const update = await this.history.getUpdate(name, id);
      if (typeof precondition !== 'string' || !precondition)
        throw new RestoreConflict('missing-or-invalid-precondition');
      if (!update) throw new RestoreConflict('snapshot-not-found');
      if (!document) throw new RestoreConflict('document-not-open');
      const generation = await this.generation(name);
      this.requireCheckpoint(name, document, precondition);
      const previousState = this.runtime.documents.encode(document);
      try {
        await this.history.record({
          docName: name,
          update: previousState,
          contentHash: this.runtime.documents.contentHash(document),
          authorIds: [...(this.pendingAuthors.get(name) ?? [])],
          contract: this.contractFor(name),
        });
      } catch {
        throw new RestoreWriteError(false);
      }
      requireContract(clientContract, this.contractFor(name));
      requireContract(
        snapshotContract ? upgradeStoredContract(snapshotContract) : null,
        this.contractFor(name),
      );
      this.requireCheckpoint(name, document, precondition);
      const planned = this.runtime.documents.create();
      let release!: () => void;
      try {
        this.runtime.documents.apply(
          planned,
          this.runtime.documents.encode(document),
        );
        this.runtime.documents.restore(planned, update);
        const currentState = this.runtime.documents.encode(planned);
        if (!Number.isSafeInteger(generation + 1))
          throw new RestoreConflict('restore-generation-exhausted');
        this.restoring.set(
          name,
          new Promise<void>((resolve) => {
            release = resolve;
          }),
        );
        this.restorePhase(name, 'prepare');
        try {
          await this.persistence.store(name, currentState, generation + 1);
        } catch {
          throw new RestoreWriteError(false);
        }
        this.generations.set(name, generation + 1);
        this.restorePhase(name, 'commit');
        this.runtime.documents.apply(document, currentState, 'history-restore');
        this.checkpoints.set(name, {
          hash: this.runtime.documents.contentHash(document),
          token: this.runtime.newToken(),
        });
        this.pendingAuthors.delete(name);
        this.observedHashes.set(
          name,
          this.runtime.documents.contentHash(document),
        );
        try {
          await this.history.record({
            docName: name,
            update: currentState,
            contentHash: this.runtime.documents.contentHash(document),
            authorIds: userId ? [userId] : [],
            kind: 'restore',
            contract: this.contractFor(name),
          });
        } catch {
          throw new RestoreWriteError(true);
        }
        return currentState.byteLength;
      } finally {
        this.runtime.documents.destroy(planned);
        if (release) {
          this.restoring.delete(name);
          this.restorePhase(name, 'finish');
          release();
        }
      }
    });
  }
}
