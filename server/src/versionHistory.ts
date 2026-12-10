import * as Y from 'yjs';
import { randomUUID } from 'node:crypto';
import { FileHistoryStore, HistoryEntry } from './history';
import { authorNames, contentHash, renderHistoryPreview } from './historyContent';
import { DocumentPersistence } from './persistence';
import { restoreEditorContent } from './restore';
import { DEFAULT_FONT_ID, documentFontId } from './documentSettings';
import { BASELINE_CONTRACT, CURRENT_CONTRACT, CollaborationContract, readContract, requireContract, upgradeStoredContract, RestoreGenerationError } from '../../shared/compatibility';
import type { ComparisonSource, HistoryComparison } from '../../shared/historyComparison';
import { compareHistoryContent, HistoryComparisonError } from './historyComparison';
import { DocumentDeletedError } from '../../shared/documentAdmin';

export class RestoreConflict extends Error {
  constructor(readonly reason: string) { super(reason); }
}

export class RestoreWriteError extends Error {
  constructor(readonly applied: boolean) { super(applied ? 'restore-applied-history-unavailable' : 'restore-save-failed'); }
}

export class VersionHistoryService {
  private readonly observedHashes = new Map<string, string>();
  private readonly pendingAuthors = new Map<string, Set<string>>();
  private readonly documentTasks = new Map<string, Promise<void>>();
  private readonly checkpoints = new Map<string, { hash: string; token: string }>();
  private readonly generations = new Map<string, number>();
  private readonly restoring = new Map<string, Promise<void>>();
  private readonly retired = new Set<string>();

  async ready(name: string): Promise<void> { await this.restoring.get(name); }

  async generation(name: string): Promise<number> {
    await this.ready(name);
    if (!this.generations.has(name)) {
      const stored = await this.persistence.loadRecord(name);
      if (!this.generations.has(name)) this.generations.set(name, stored?.restoreGeneration ?? 0);
    }
    return this.generations.get(name)!;
  }

  requireGeneration(name: string, generation: number): void {
    if (generation !== this.generations.get(name)) throw new RestoreGenerationError();
  }

  isRestoring(name: string): boolean { return this.restoring.has(name); }

  private checkpoint(name: string, document: Y.Doc): string {
    const hash = contentHash(document);
    if (this.checkpoints.get(name)?.hash !== hash) this.checkpoints.set(name, { hash, token: randomUUID() });
    return this.checkpoints.get(name)!.token;
  }

  private requireCheckpoint(name: string, document: Y.Doc, precondition: unknown): void {
    if (typeof precondition !== 'string' || !precondition) throw new RestoreConflict('missing-or-invalid-precondition');
    if (precondition !== this.checkpoint(name, document)) throw new RestoreConflict('stale-preview');
  }

  constructor(
    private readonly persistence: DocumentPersistence,
    private readonly history: FileHistoryStore,
    private readonly contractFor: (name: string) => Readonly<CollaborationContract> = () => CURRENT_CONTRACT,
    private readonly restorePhase: (name: string, phase: 'prepare' | 'commit' | 'finish') => void = () => {},
  ) {}

  private async serialize<T>(name: string, task: () => Promise<T>): Promise<T> {
    const previous = this.documentTasks.get(name);
    const current = (async () => {
      await previous;
      return task();
    })();
    const settled = current.then(() => undefined, () => undefined);
    this.documentTasks.set(name, settled);
    try {
      return await current;
    } finally {
      if (this.documentTasks.get(name) === settled) this.documentTasks.delete(name);
    }
  }

  async load(name: string, document: Y.Doc): Promise<void> {
    if (this.retired.has(name)) throw new DocumentDeletedError();
    await this.ready(name);
    const stored = await this.persistence.loadRecord(name);
    if (stored) Y.applyUpdate(document, stored.update);
    this.generations.set(name, stored?.restoreGeneration ?? 0);
    this.observedHashes.set(name, contentHash(document));
    // Hocuspocus hooks run asynchronously; capture even edit-then-undo transactions immediately.
    document.on('afterTransaction', () => { this.checkpoint(name, document); });
  }

  observe(name: string, document: Y.Doc, userId: unknown): void {
    this.checkpoint(name, document);
    const hash = contentHash(document);
    if (hash === this.observedHashes.get(name)) return;
    this.observedHashes.set(name, hash);
    if (typeof userId === 'string' && userId) {
      const authors = this.pendingAuthors.get(name) ?? new Set<string>();
      authors.add(userId);
      this.pendingAuthors.set(name, authors);
    }
  }

  async save(name: string, document: Y.Doc): Promise<number> {
    return this.serialize(name, async () => {
      if (this.retired.has(name)) return 0;
      this.contractFor(name);
      const generation = await this.generation(name);
      const state = Y.encodeStateAsUpdate(document);
      const hash = contentHash(document);
      const authors = this.pendingAuthors.get(name) ?? new Set<string>();
      this.pendingAuthors.set(name, new Set());
      try {
        await this.persistence.store(name, state, generation);
        if (document.getXmlFragment('default').length > 0 || documentFontId(document) !== DEFAULT_FONT_ID ||
          (await this.history.list(name)).length > 0) {
          await this.history.record({ docName: name, update: state, contentHash: hash, authorIds: [...authors], contract: this.contractFor(name) });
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

  async list(name: string, activeDocument?: Y.Doc): Promise<Array<Omit<HistoryEntry, 'contentHash' | 'authorIds'> & { authors: string[] }>> {
    const entries = await this.history.list(name);
    const document = activeDocument ?? new Y.Doc();
    try {
      if (!activeDocument) {
        const stored = await this.persistence.load(name);
        if (stored) Y.applyUpdate(document, stored);
      }
      return entries.map(({ id, docName, timestamp, size, kind, authorIds, name, pinned, metadataVersion }) => ({
        id,
        docName,
        timestamp,
        size,
        kind,
        name, pinned, metadataVersion,
        authors: authorNames(document, authorIds),
      }));
    } finally {
      if (!activeDocument) document.destroy();
    }
  }

  async updateMetadata(name: string, id: string, input: Record<string, unknown>) {
    return this.serialize(name, async () => {
      if (this.retired.has(name)) throw new DocumentDeletedError();
      this.contractFor(name);
      const result = await this.history.updateMetadata(name, id, input);
      return {
        ...result,
        entry: result.entry ? { id: result.entry.id, name: result.entry.name, pinned: result.entry.pinned, metadataVersion: result.entry.metadataVersion } : null,
      };
    });
  }

  async preview(name: string, id: string, activeDocument?: Y.Doc): Promise<{ found: boolean; html?: string; fontId?: string; precondition?: string }> {
    await this.ready(name);
    const update = await this.history.getUpdate(name, id);
    if (!update) return { found: false };
    const document = activeDocument ?? new Y.Doc();
    try {
      if (!activeDocument) {
        const stored = await this.persistence.load(name);
        if (stored) Y.applyUpdate(document, stored);
      }
      return { found: true, ...renderHistoryPreview(update), precondition: this.checkpoint(name, document) };
    } finally { if (!activeDocument) document.destroy(); }
  }

  private async readLive<T>(name: string, getDocument: () => Y.Doc | undefined, read: (document: Y.Doc) => T): Promise<T> {
    await this.ready(name);
    const active = getDocument();
    if (active) return read(active);
    const generation = this.generations.get(name);
    const stored = await this.persistence.load(name);
    await this.ready(name);
    // A collaborator may have opened the document while disk I/O was pending.
    const opened = getDocument();
    if (opened) return read(opened);
    if (generation !== this.generations.get(name)) return this.readLive(name, getDocument, read);
    const document = new Y.Doc();
    try {
      if (stored) Y.applyUpdate(document, stored);
      return read(document);
    } finally { document.destroy(); }
  }

  async revision(name: string, getDocument: () => Y.Doc | undefined): Promise<{ revision: string }> {
    return this.readLive(name, getDocument, (document) => ({ revision: contentHash(document) }));
  }

  async compare(name: string, from: string, to: string, getDocument: () => Y.Doc | undefined): Promise<HistoryComparison> {
    if (!from || !to || (from === 'live' && to === 'live')) throw new HistoryComparisonError('invalid-sources');
    const entries = await this.history.list(name);
    const snapshots = new Map<string, { update: Uint8Array; entry: HistoryEntry }>();
    for (const id of new Set([from, to].filter((value) => value !== 'live'))) {
      const entry = entries.find((item) => item.id === id);
      if (!entry) throw new HistoryComparisonError('snapshot-not-found', 404);
      const contract = readContract(entry.contract ?? BASELINE_CONTRACT);
      requireContract(contract ? upgradeStoredContract(contract) : null, this.contractFor(name));
      let update: Uint8Array | undefined;
      try { update = await this.history.getUpdate(name, id); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new HistoryComparisonError('snapshot-not-found', 404);
        throw error;
      }
      if (!update) throw new HistoryComparisonError('snapshot-not-found', 404);
      snapshots.set(id, { update, entry });
    }
    return this.readLive(name, getDocument, (document) => {
      const timestamp = Date.now();
      const live = from === 'live' || to === 'live' ? Y.encodeStateAsUpdate(document) : null;
      const source = (id: string): { metadata: ComparisonSource; update: Uint8Array } => {
        if (id === 'live') return { metadata: { id, timestamp, authors: [], fontId: documentFontId(document) }, update: live! };
        const { update, entry } = snapshots.get(id)!;
        return {
          metadata: { id, timestamp: entry.timestamp, authors: authorNames(document, entry.authorIds), fontId: renderHistoryPreview(update).fontId, name: entry.name, pinned: entry.pinned },
          update,
        };
      };
      const left = source(from);
      const right = source(to);
      return {
        from: left.metadata, to: right.metadata,
        ...compareHistoryContent(left.update, right.update),
        liveRevision: live ? contentHash(document) : null,
      };
    });
  }

  async restore(name: string, id: string, document: Y.Doc | undefined, userId: string, clientContract: CollaborationContract | null, precondition?: unknown): Promise<number | undefined> {
    return this.serialize(name, async () => {
      if (this.retired.has(name)) throw new DocumentDeletedError();
      requireContract(clientContract, this.contractFor(name));
      const entry = (await this.history.list(name)).find((item) => item.id === id);
      const snapshotContract = readContract(entry?.contract ?? BASELINE_CONTRACT);
      if (entry) requireContract(snapshotContract ? upgradeStoredContract(snapshotContract) : null, this.contractFor(name));
      const update = await this.history.getUpdate(name, id);
      if (typeof precondition !== 'string' || !precondition) throw new RestoreConflict('missing-or-invalid-precondition');
      if (!update) throw new RestoreConflict('snapshot-not-found');
      if (!document) throw new RestoreConflict('document-not-open');
      const generation = await this.generation(name);
      this.requireCheckpoint(name, document, precondition);
      const previousState = Y.encodeStateAsUpdate(document);
      try {
        await this.history.record({
          docName: name, update: previousState, contentHash: contentHash(document),
          authorIds: [...(this.pendingAuthors.get(name) ?? [])], contract: this.contractFor(name),
        });
      } catch { throw new RestoreWriteError(false); }
      requireContract(clientContract, this.contractFor(name));
      requireContract(snapshotContract ? upgradeStoredContract(snapshotContract) : null, this.contractFor(name));
      this.requireCheckpoint(name, document, precondition);
      const planned = new Y.Doc();
      let release!: () => void;
      try {
        Y.applyUpdate(planned, Y.encodeStateAsUpdate(document));
        restoreEditorContent(planned, update);
        const currentState = Y.encodeStateAsUpdate(planned);
        if (!Number.isSafeInteger(generation + 1)) throw new RestoreConflict('restore-generation-exhausted');
        this.restoring.set(name, new Promise<void>((resolve) => { release = resolve; }));
        this.restorePhase(name, 'prepare');
        try { await this.persistence.store(name, currentState, generation + 1); }
        catch { throw new RestoreWriteError(false); }
        this.generations.set(name, generation + 1);
        this.restorePhase(name, 'commit');
        Y.applyUpdate(document, currentState, 'history-restore');
        this.checkpoints.set(name, { hash: contentHash(document), token: randomUUID() });
        this.pendingAuthors.delete(name);
        this.observedHashes.set(name, contentHash(document));
        try {
          await this.history.record({
            docName: name, update: currentState, contentHash: contentHash(document),
            authorIds: userId ? [userId] : [], kind: 'restore', contract: this.contractFor(name),
          });
        } catch { throw new RestoreWriteError(true); }
        return currentState.byteLength;
      } finally {
        planned.destroy();
        if (release) {
          this.restoring.delete(name);
          this.restorePhase(name, 'finish');
          release();
        }
      }
    });
  }
}
