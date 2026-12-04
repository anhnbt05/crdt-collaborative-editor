import * as Y from 'yjs';
import { FileHistoryStore, HistoryEntry } from './history';
import { authorNames, contentHash, renderHistoryPreview } from './historyContent';
import { DocumentPersistence } from './persistence';
import { restoreEditorContent } from './restore';
import { DEFAULT_FONT_ID, documentFontId } from './documentSettings';
import { BASELINE_CONTRACT, CollaborationContract, readContract, requireContract } from '../../shared/compatibility';

export class VersionHistoryService {
  private readonly observedHashes = new Map<string, string>();
  private readonly pendingAuthors = new Map<string, Set<string>>();
  private readonly documentTasks = new Map<string, Promise<void>>();

  constructor(
    private readonly persistence: DocumentPersistence,
    private readonly history: FileHistoryStore,
    private readonly contractFor: (name: string) => Readonly<CollaborationContract> = () => BASELINE_CONTRACT,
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
    const stored = await this.persistence.load(name);
    if (stored) Y.applyUpdate(document, stored);
    this.observedHashes.set(name, contentHash(document));
  }

  observe(name: string, document: Y.Doc, userId: unknown): void {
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
      const state = Y.encodeStateAsUpdate(document);
      const hash = contentHash(document);
      const authors = this.pendingAuthors.get(name) ?? new Set<string>();
      this.pendingAuthors.set(name, new Set());
      try {
        await this.persistence.store(name, state);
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

  async list(name: string, activeDocument?: Y.Doc): Promise<Array<Omit<HistoryEntry, 'contentHash' | 'authorIds'> & { authors: string[] }>> {
    const entries = await this.history.list(name);
    const document = activeDocument ?? new Y.Doc();
    try {
      if (!activeDocument) {
        const stored = await this.persistence.load(name);
        if (stored) Y.applyUpdate(document, stored);
      }
      return entries.map(({ id, docName, timestamp, size, kind, authorIds }) => ({
        id,
        docName,
        timestamp,
        size,
        kind,
        authors: authorNames(document, authorIds),
      }));
    } finally {
      if (!activeDocument) document.destroy();
    }
  }

  async preview(name: string, id: string): Promise<{ found: boolean; html?: string; fontId?: string }> {
    const update = await this.history.getUpdate(name, id);
    return update ? { found: true, ...renderHistoryPreview(update) } : { found: false };
  }

  async restore(name: string, id: string, document: Y.Doc | undefined, userId: string, clientContract: CollaborationContract | null): Promise<number | undefined> {
    return this.serialize(name, async () => {
      requireContract(clientContract, this.contractFor(name));
      const entry = (await this.history.list(name)).find((item) => item.id === id);
      if (entry) requireContract(readContract(entry.contract ?? BASELINE_CONTRACT), this.contractFor(name));
      const update = await this.history.getUpdate(name, id);
      if (!update || !document) return undefined;
      const previousState = Y.encodeStateAsUpdate(document);
      await this.history.record({
        docName: name,
        update: previousState,
        contentHash: contentHash(document),
        authorIds: [...(this.pendingAuthors.get(name) ?? [])],
        contract: this.contractFor(name),
      });
      requireContract(clientContract, this.contractFor(name));
      requireContract(readContract(entry?.contract ?? BASELINE_CONTRACT), this.contractFor(name));
      restoreEditorContent(document, update);
      this.pendingAuthors.delete(name);
      this.observedHashes.set(name, contentHash(document));
      const currentState = Y.encodeStateAsUpdate(document);
      await this.persistence.store(name, currentState);
      await this.history.record({
        docName: name,
        update: currentState,
        contentHash: contentHash(document),
        authorIds: userId ? [userId] : [],
        kind: 'restore',
        contract: this.contractFor(name),
      });
      return currentState.byteLength;
    });
  }
}
