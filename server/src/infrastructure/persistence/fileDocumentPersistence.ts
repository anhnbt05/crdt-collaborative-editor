import { documentStorageKey } from './documentStorageKey';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readRestoreGeneration } from '../../../../shared/compatibility';
import {
  readMutationReceipt,
  type MutationReceipt,
} from '../../domain/mutationReceipt';

import type {
  DocumentPersistence,
  StoredDocument,
} from '../../application/ports/documentPersistence';

const STATE_HEADER = Buffer.from('CRDT-STATE-1\n');

export function decodeStoredDocument(stored: Buffer): StoredDocument {
  if (!stored.subarray(0, STATE_HEADER.length).equals(STATE_HEADER))
    return { update: stored, restoreGeneration: 0 };
  const record = JSON.parse(
    stored.subarray(STATE_HEADER.length).toString('utf8'),
  ) as Record<string, unknown>;
  const restoreGeneration = readRestoreGeneration(record.restoreGeneration);
  if (restoreGeneration === null || typeof record.update !== 'string')
    throw new Error('Invalid persisted document state');
  if (record.receipts !== undefined && !Array.isArray(record.receipts))
    throw new Error('Invalid mutation receipts');
  const receipts = (record.receipts as unknown[] | undefined)?.map(
    readMutationReceipt,
  );
  return {
    update: Buffer.from(record.update, 'base64'),
    restoreGeneration,
    receipts,
  };
}

/** One atomic file holds Yjs state and its restore generation. File names never contain user input. */
export class FileDocumentPersistence implements DocumentPersistence {
  private readonly pendingWrites = new Map<string, Promise<void>>();

  constructor(private readonly directory: string) {}

  private path(name: string): string {
    return join(this.directory, `${documentStorageKey(name)}.yjs`);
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

  async store(
    name: string,
    state: Uint8Array,
    restoreGeneration?: number,
  ): Promise<void> {
    return this.write(name, state, restoreGeneration);
  }

  async storeWithReceipt(
    name: string,
    state: Uint8Array,
    restoreGeneration: number,
    receipt: MutationReceipt,
  ): Promise<void> {
    return this.write(name, state, restoreGeneration, receipt);
  }

  private async write(
    name: string,
    state: Uint8Array,
    restoreGeneration?: number,
    receipt?: MutationReceipt,
  ): Promise<void> {
    if (
      restoreGeneration !== undefined &&
      readRestoreGeneration(restoreGeneration) === null
    )
      throw new Error('Invalid restore generation');
    const previous = this.pendingWrites.get(name);
    const write = (async () => {
      await previous?.catch(() => undefined);
      let prior: StoredDocument | undefined;
      try {
        prior = decodeStoredDocument(await readFile(this.path(name)));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
      const receipts = (prior?.receipts ?? []).filter(
        (item) => item.expiresAt > Date.now() && item.id !== receipt?.id,
      );
      if (receipt) receipts.push(receipt);
      if (receipts.length > 256)
        throw new Error('Document receipt capacity exceeded');
      const generation = restoreGeneration ?? prior?.restoreGeneration ?? 0;
      const encoded = Buffer.concat([
        STATE_HEADER,
        Buffer.from(
          JSON.stringify({
            restoreGeneration: generation,
            update: Buffer.from(state).toString('base64'),
            ...(receipts.length ? { receipts } : {}),
          }),
        ),
      ]);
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
      if (this.pendingWrites.get(name) === write)
        this.pendingWrites.delete(name);
    }
  }

  async removeStorageKey(storageKey: string): Promise<void> {
    if (!/^[a-f0-9]{64}$/.test(storageKey))
      throw new Error('Invalid storage key');
    await Promise.all(
      [...this.pendingWrites]
        .filter(([name]) => documentStorageKey(name) === storageKey)
        .map(([, task]) => task),
    );
    await rm(join(this.directory, `${storageKey}.yjs`), { force: true });
  }
}
