import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BASELINE_CONTRACT, CURRENT_CONTRACT, CollaborationContract, sameContract, upgradeStoredContract } from '../../shared/compatibility';
import { HistoryMetadata, MAX_HISTORY_NAME_LENGTH, MAX_PINNED_SNAPSHOTS, MAX_UNPINNED_SNAPSHOTS } from '../../shared/historyMetadata';

export type HistoryKind = 'edit' | 'restore';

export interface HistoryEntry extends HistoryMetadata {
  id: string;
  docName: string;
  timestamp: number;
  size: number;
  contentHash: string;
  authorIds: string[];
  kind: HistoryKind;
  contract?: CollaborationContract;
}

export interface RecordVersion {
  docName: string;
  update: Uint8Array;
  contentHash: string;
  authorIds: string[];
  kind?: HistoryKind;
  contract?: CollaborationContract;
}

export const MAX_SNAPSHOTS = MAX_UNPINNED_SNAPSHOTS;

export interface HistoryStore {
  list(docName: string): Promise<HistoryEntry[]>;
  getUpdate(docName: string, id: string): Promise<Uint8Array | undefined>;
  record(input: RecordVersion): Promise<boolean>;
  updateMetadata(docName: string, id: string, input: Record<string, unknown>): Promise<{ entry: HistoryEntry | null; cleanupFailed?: boolean }>;
}

export class HistoryMetadataError extends Error {
  constructor(readonly reason: string, readonly status = 400) { super(reason); }
}

function retainedEntries(entries: HistoryEntry[]): HistoryEntry[] {
  let ordinary = 0;
  return entries.filter((entry) => entry.pinned || ++ordinary <= MAX_SNAPSHOTS);
}

export class FileHistoryStore implements HistoryStore {
  private readonly writes = new Map<string, Promise<void>>();

  constructor(private readonly root: string) {}

  private directory(docName: string): string {
    return join(this.root, createHash('sha256').update(docName).digest('hex'));
  }

  private async entries(docName: string): Promise<HistoryEntry[]> {
    try {
      const entries = JSON.parse(await readFile(join(this.directory(docName), 'index.json'), 'utf8')) as HistoryEntry[];
      return entries.map((entry) => ({ ...entry, name: entry.name ?? '', pinned: entry.pinned ?? false, metadataVersion: entry.metadataVersion ?? 0 }));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
  }

  private async settled(docName: string): Promise<void> {
    await this.writes.get(docName);
  }

  private async serialize<T>(docName: string, task: () => Promise<T>): Promise<T> {
    const previous = this.writes.get(docName);
    const current = (async () => { await previous; return task(); })();
    const settled = current.then(() => undefined, () => undefined);
    this.writes.set(docName, settled);
    try { return await current; }
    finally { if (this.writes.get(docName) === settled) this.writes.delete(docName); }
  }

  private async writeIndex(docName: string, entries: HistoryEntry[]): Promise<void> {
    const directory = this.directory(docName);
    const temporary = join(directory, `${randomUUID()}.tmp`);
    try {
      await writeFile(temporary, `${JSON.stringify(entries)}\n`, 'utf8');
      await rename(temporary, join(directory, 'index.json'));
    } finally { await rm(temporary, { force: true }).catch(() => undefined); }
  }

  private async removeExpired(docName: string, previous: HistoryEntry[], retained: HistoryEntry[]): Promise<void> {
    const ids = new Set(retained.map((entry) => entry.id));
    await Promise.all(previous.filter((entry) => !ids.has(entry.id)).map((entry) =>
      rm(join(this.directory(docName), `${entry.id}.yjs`), { force: true }),
    ));
  }

  async updateMetadata(docName: string, id: string, input: Record<string, unknown>): Promise<{ entry: HistoryEntry | null; cleanupFailed?: boolean }> {
    if (!Number.isSafeInteger(input.metadataVersion) || Number(input.metadataVersion) < 0 ||
      (!('name' in input) && !('pinned' in input)) ||
      ('name' in input && (typeof input.name !== 'string' || /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u.test(input.name) || [...input.name.trim()].length > MAX_HISTORY_NAME_LENGTH)) ||
      ('pinned' in input && typeof input.pinned !== 'boolean') ||
      ('confirmRemoval' in input && typeof input.confirmRemoval !== 'boolean')) throw new HistoryMetadataError('invalid-metadata');
    return this.serialize(docName, async () => {
      const entries = await this.entries(docName);
      const entry = entries.find((item) => item.id === id);
      if (!entry) throw new HistoryMetadataError('snapshot-not-found', 404);
      if (entry.metadataVersion !== input.metadataVersion) throw new HistoryMetadataError('metadata-conflict', 409);
      if (entry.metadataVersion === Number.MAX_SAFE_INTEGER) throw new HistoryMetadataError('metadata-version-exhausted', 409);
      if (input.pinned === true && !entry.pinned && entries.filter((item) => item.pinned).length >= MAX_PINNED_SNAPSHOTS) {
        throw new HistoryMetadataError('pin-limit-reached', 409);
      }
      const updated = {
        ...entry,
        name: typeof input.name === 'string' ? input.name.trim() : entry.name,
        pinned: typeof input.pinned === 'boolean' ? input.pinned : entry.pinned,
        metadataVersion: entry.metadataVersion + 1,
      };
      const next = retainedEntries(entries.map((item) => item.id === id ? updated : item));
      const retained = next.some((item) => item.id === id);
      if (!retained && input.confirmRemoval !== true) throw new HistoryMetadataError('unpin-confirmation-required', 409);
      await this.writeIndex(docName, next);
      try { await this.removeExpired(docName, entries, next); }
      catch { return { entry: retained ? updated : null, cleanupFailed: true }; }
      return { entry: retained ? updated : null };
    });
  }

  async list(docName: string): Promise<HistoryEntry[]> {
    await this.settled(docName);
    return this.entries(docName);
  }

  async getUpdate(docName: string, id: string): Promise<Uint8Array | undefined> {
    await this.settled(docName);
    if (!(await this.entries(docName)).some((entry) => entry.id === id)) return undefined;
    return readFile(join(this.directory(docName), `${id}.yjs`));
  }

  async record(input: RecordVersion): Promise<boolean> {
    return this.serialize(input.docName, async () => {
      const entries = await this.entries(input.docName);
      if (input.kind !== 'restore' && entries[0]?.contentHash === input.contentHash &&
        sameContract(upgradeStoredContract(entries[0].contract ?? BASELINE_CONTRACT), input.contract ?? CURRENT_CONTRACT)) return false;

      const directory = this.directory(input.docName);
      await mkdir(directory, { recursive: true });
      const id = randomUUID();
      const snapshotPath = join(directory, `${id}.yjs`);
      const entry: HistoryEntry = {
        id,
        docName: input.docName,
        timestamp: Date.now(),
        size: input.update.byteLength,
        contentHash: input.contentHash,
        authorIds: [...new Set(input.authorIds.filter(Boolean))],
        kind: input.kind ?? 'edit',
        contract: input.contract ?? CURRENT_CONTRACT,
        name: '', pinned: false, metadataVersion: 0,
      };
      const next = retainedEntries([entry, ...entries]);
      try {
        await writeFile(snapshotPath, input.update);
        await this.writeIndex(input.docName, next);
      } catch (error) {
        await rm(snapshotPath, { force: true });
        throw error;
      }
      await this.removeExpired(input.docName, entries, next);
      return true;
    });
  }
}
