import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readRestoreGeneration } from '../../shared/compatibility';

export interface StoredDocument {
  update: Uint8Array;
  restoreGeneration: number;
}

const STATE_HEADER = Buffer.from('CRDT-STATE-1\n');

export function decodeStoredDocument(stored: Buffer): StoredDocument {
  if (!stored.subarray(0, STATE_HEADER.length).equals(STATE_HEADER)) return { update: stored, restoreGeneration: 0 };
  const record = JSON.parse(stored.subarray(STATE_HEADER.length).toString('utf8')) as Record<string, unknown>;
  const restoreGeneration = readRestoreGeneration(record.restoreGeneration);
  if (restoreGeneration === null || typeof record.update !== 'string') throw new Error('Invalid persisted document state');
  return { update: Buffer.from(record.update, 'base64'), restoreGeneration };
}

export interface DocumentPersistence {
  load(name: string): Promise<Uint8Array | undefined>;
  loadRecord(name: string): Promise<StoredDocument | undefined>;
  store(name: string, state: Uint8Array, restoreGeneration?: number): Promise<void>;
}

/** One atomic file holds Yjs state and its restore generation. File names never contain user input. */
export class FileDocumentPersistence implements DocumentPersistence {
  private readonly pendingWrites = new Map<string, Promise<void>>();

  constructor(private readonly directory: string) {}

  private path(name: string): string {
    return join(this.directory, `${createHash('sha256').update(name).digest('hex')}.yjs`);
  }

  async load(name: string): Promise<Uint8Array | undefined> {
    return (await this.loadRecord(name))?.update;
  }

  async loadRecord(name: string): Promise<StoredDocument | undefined> {
    await this.pendingWrites.get(name);
    try {
      const stored = await readFile(this.path(name));
      return decodeStoredDocument(stored);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw error;
    }
  }

  async store(name: string, state: Uint8Array, restoreGeneration?: number): Promise<void> {
    if (restoreGeneration !== undefined && readRestoreGeneration(restoreGeneration) === null) throw new Error('Invalid restore generation');
    const encoded = restoreGeneration === undefined ? state : Buffer.concat([STATE_HEADER,
      Buffer.from(JSON.stringify({ restoreGeneration, update: Buffer.from(state).toString('base64') })),
    ]);
    const previous = this.pendingWrites.get(name);
    const write = (async () => {
      await previous?.catch(() => undefined);
      await mkdir(this.directory, { recursive: true });
      const target = this.path(name);
      const temporary = `${target}.${randomUUID()}.tmp`;
      try {
        await writeFile(temporary, encoded);
        await rename(temporary, target);
      } catch (error) {
        await rm(temporary, { force: true });
        throw error;
      }
    })();
    this.pendingWrites.set(name, write);
    try {
      await write;
    } finally {
      if (this.pendingWrites.get(name) === write) this.pendingWrites.delete(name);
    }
  }

  async removeStorageKey(storageKey: string): Promise<void> {
    if (!/^[a-f0-9]{64}$/.test(storageKey)) throw new Error('Invalid storage key');
    await Promise.all([...this.pendingWrites].filter(([name]) => createHash('sha256').update(name).digest('hex') === storageKey)
      .map(([, task]) => task));
    await rm(join(this.directory, `${storageKey}.yjs`), { force: true });
  }
}
