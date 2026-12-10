import { documentStorageKey } from './documentStorageKey';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  BASELINE_CONTRACT,
  CURRENT_CONTRACT,
  sameContract,
  upgradeStoredContract,
} from '../../../../shared/compatibility';

import type { HistoryEntry, RecordVersion } from '../../domain/history';
import type { HistoryStore } from '../../application/ports/historyStore';
import { retainedEntries, validateHistoryMetadata, planHistoryMetadata } from '../../domain/historyMetadataPolicy';

export class FileHistoryStore implements HistoryStore {
  private readonly writes = new Map<string, Promise<void>>();

  constructor(private readonly root: string) {}

  private directory(docName: string): string {
    return join(this.root, documentStorageKey(docName));
  }

  private async entries(docName: string): Promise<HistoryEntry[]> {
    try {
      const entries = JSON.parse(await readFile(join(this.directory(docName), 'index.json'), 'utf8')) as HistoryEntry[];
      return entries.map((entry) => ({
        ...entry,
        name: entry.name ?? '',
        pinned: entry.pinned ?? false,
        metadataVersion: entry.metadataVersion ?? 0,
      }));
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
    const current = (async () => {
      await previous;
      return task();
    })();
    const settled = current.then(
      () => undefined,
      () => undefined,
    );
    this.writes.set(docName, settled);
    try {
      return await current;
    } finally {
      if (this.writes.get(docName) === settled) this.writes.delete(docName);
    }
  }

  private async writeIndex(docName: string, entries: HistoryEntry[]): Promise<void> {
    const directory = this.directory(docName);
    const temporary = join(directory, `${randomUUID()}.tmp`);
    try {
      await writeFile(temporary, `${JSON.stringify(entries)}\n`, 'utf8');
      await rename(temporary, join(directory, 'index.json'));
    } finally {
      await rm(temporary, { force: true }).catch(() => undefined);
    }
  }

  private async removeExpired(docName: string, previous: HistoryEntry[], retained: HistoryEntry[]): Promise<void> {
    const ids = new Set(retained.map((entry) => entry.id));
    await Promise.all(
      previous
        .filter((entry) => !ids.has(entry.id))
        .map((entry) => rm(join(this.directory(docName), `${entry.id}.yjs`), { force: true })),
    );
  }

  async updateMetadata(
    docName: string,
    id: string,
    input: Record<string, unknown>,
  ): Promise<{ entry: HistoryEntry | null; cleanupFailed?: boolean }> {
    validateHistoryMetadata(input);
    return this.serialize(docName, async () => {
      const entries = await this.entries(docName);
      const { next, entry } = planHistoryMetadata(entries, id, input);
      await this.writeIndex(docName, next);
      try {
        await this.removeExpired(docName, entries, next);
      } catch {
        return { entry, cleanupFailed: true };
      }
      return { entry };
    });
  }

  async list(docName: string): Promise<HistoryEntry[]> {
    await this.settled(docName);
    return this.entries(docName);
  }

  async getUpdate(docName: string, id: string): Promise<Uint8Array | undefined> {
    await this.settled(docName);
    if (!(await this.entries(docName)).some((entry) => entry.id === id)) return undefined;
    try {
      return await readFile(join(this.directory(docName), `${id}.yjs`));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw error;
    }
  }

  async record(input: RecordVersion): Promise<boolean> {
    return this.serialize(input.docName, async () => {
      const entries = await this.entries(input.docName);
      if (
        input.kind !== 'restore' &&
        entries[0]?.contentHash === input.contentHash &&
        sameContract(
          upgradeStoredContract(entries[0].contract ?? BASELINE_CONTRACT),
          input.contract ?? CURRENT_CONTRACT,
        )
      )
        return false;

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
        name: '',
        pinned: false,
        metadataVersion: 0,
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
