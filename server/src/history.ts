import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BASELINE_CONTRACT, CURRENT_CONTRACT, CollaborationContract, sameContract, upgradeStoredContract } from '../../shared/compatibility';

export type HistoryKind = 'edit' | 'restore';

export interface HistoryEntry {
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

export const MAX_SNAPSHOTS = 200;

export class FileHistoryStore {
  private readonly writes = new Map<string, Promise<void>>();

  constructor(private readonly root: string) {}

  private directory(docName: string): string {
    return join(this.root, createHash('sha256').update(docName).digest('hex'));
  }

  private async entries(docName: string): Promise<HistoryEntry[]> {
    try {
      return JSON.parse(await readFile(join(this.directory(docName), 'index.json'), 'utf8')) as HistoryEntry[];
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
  }

  private async settled(docName: string): Promise<void> {
    await this.writes.get(docName);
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
    const previous = this.writes.get(input.docName);
    let recorded = false;
    const write = (async () => {
      await previous?.catch(() => undefined);
      const entries = await this.entries(input.docName);
      if (input.kind !== 'restore' && entries[0]?.contentHash === input.contentHash &&
        sameContract(upgradeStoredContract(entries[0].contract ?? BASELINE_CONTRACT), input.contract ?? CURRENT_CONTRACT)) return;

      const directory = this.directory(input.docName);
      await mkdir(directory, { recursive: true });
      const id = randomUUID();
      const snapshotPath = join(directory, `${id}.yjs`);
      const indexPath = join(directory, 'index.json');
      const temporaryIndex = join(directory, `${id}.tmp`);
      const entry: HistoryEntry = {
        id,
        docName: input.docName,
        timestamp: Date.now(),
        size: input.update.byteLength,
        contentHash: input.contentHash,
        authorIds: [...new Set(input.authorIds.filter(Boolean))],
        kind: input.kind ?? 'edit',
        contract: input.contract ?? CURRENT_CONTRACT,
      };
      const next = [entry, ...entries].slice(0, MAX_SNAPSHOTS);
      try {
        await writeFile(snapshotPath, input.update);
        await writeFile(temporaryIndex, `${JSON.stringify(next)}\n`, 'utf8');
        await rename(temporaryIndex, indexPath);
        recorded = true;
      } catch (error) {
        await Promise.all([rm(snapshotPath, { force: true }), rm(temporaryIndex, { force: true })]);
        throw error;
      }
      await Promise.all(entries.slice(MAX_SNAPSHOTS - 1).map((old) =>
        rm(join(directory, `${old.id}.yjs`), { force: true }),
      ));
    })();
    this.writes.set(input.docName, write);
    try {
      await write;
      return recorded;
    } finally {
      if (this.writes.get(input.docName) === write) this.writes.delete(input.docName);
    }
  }
}
