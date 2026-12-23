import { documentStorageKey } from './documentStorageKey';
import { randomUUID } from 'node:crypto';
import {
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';
import * as Y from 'yjs';
import { DocumentDeletedError } from '../../../../shared/documentAdmin';
import { decodeStoredDocument } from './fileDocumentPersistence';

import type { CatalogDocument } from '../../domain/documentCatalog';
import { isStorageKey } from '../../domain/documentCatalog';
import { documentTitle } from '../collaboration/documentTitle';
import {
  readMutationReceipt,
  type MutationReceipt,
} from '../../domain/mutationReceipt';

function readEntry(value: unknown): CatalogDocument {
  if (!value || typeof value !== 'object')
    throw new Error('Invalid document catalog');
  const entry = value as CatalogDocument;
  if (
    typeof entry.storageKey !== 'string' ||
    !isStorageKey(entry.storageKey) ||
    !(
      entry.docId === null ||
      (typeof entry.docId === 'string' &&
        documentStorageKey(entry.docId) === entry.storageKey)
    ) ||
    typeof entry.title !== 'string' ||
    !Number.isSafeInteger(entry.stateBytes) ||
    entry.stateBytes < 0 ||
    ![entry.createdAt, entry.updatedAt, entry.deletedAt, entry.purgedAt].every(
      (time) =>
        time === null ||
        (typeof time === 'number' && Number.isSafeInteger(time) && time >= 0),
    )
  ) {
    throw new Error('Invalid document catalog');
  }
  if (entry.deletionReceipt !== undefined)
    readMutationReceipt(entry.deletionReceipt);
  return entry;
}

/** Server-owned inventory and durable tombstones; titles are display metadata, never keys. */
export class DocumentCatalog {
  private entries = new Map<string, CatalogDocument>();
  private pending = Promise.resolve();
  private closed = false;
  private readonly initialization: Promise<void>;

  constructor(private readonly directory: string) {
    this.initialization = this.initialize();
    // All consumers await ready(); do not turn a damaged catalog into an unhandled rejection.
    void this.initialization.catch(() => {});
  }

  ready(): Promise<void> {
    return this.initialization;
  }
  async flush(): Promise<void> {
    await this.ready();
    await this.pending;
  }
  async close(): Promise<void> {
    this.closed = true;
    await this.flush();
  }
  isDeleted(storageKey: string): boolean {
    const entry = this.entries.get(storageKey);
    return entry !== undefined && entry.deletedAt !== null;
  }
  requireStorageActive(storageKey: string): void {
    if (this.isDeleted(storageKey)) throw new DocumentDeletedError();
  }
  requireActive(docId: string): void {
    this.requireStorageActive(documentStorageKey(docId));
  }
  async deletedKeys(): Promise<Set<string>> {
    await this.ready();
    return new Set(
      [...this.entries.values()]
        .filter((entry) => entry.deletedAt !== null)
        .map((entry) => entry.storageKey),
    );
  }
  async list(): Promise<CatalogDocument[]> {
    await this.ready();
    await this.pending;
    return [...this.entries.values()].map((entry) => ({ ...entry }));
  }

  private async persist(): Promise<void> {
    await mkdir(this.directory, { recursive: true });
    const temporary = join(
      this.directory,
      `document-catalog.${randomUUID()}.tmp`,
    );
    try {
      await writeFile(
        temporary,
        JSON.stringify({ version: 1, documents: [...this.entries.values()] }) +
          '\n',
        'utf8',
      );
      await rename(temporary, join(this.directory, 'document-catalog.json'));
    } finally {
      await rm(temporary, { force: true });
    }
  }

  private async initialize(): Promise<void> {
    try {
      const stored = JSON.parse(
        await readFile(join(this.directory, 'document-catalog.json'), 'utf8'),
      ) as {
        version: number;
        documents: unknown[];
      };
      if (stored.version !== 1 || !Array.isArray(stored.documents))
        throw new Error('Invalid document catalog');
      for (const value of stored.documents) {
        const entry = readEntry(value);
        if (this.entries.has(entry.storageKey))
          throw new Error('Duplicate document catalog key');
        this.entries.set(entry.storageKey, entry);
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    const files = await readdir(this.directory).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return [];
        throw error;
      },
    );
    let changed = false;
    for (const filename of files.filter((file) =>
      /^[a-f0-9]{64}\.yjs$/.test(file),
    )) {
      const storageKey = filename.slice(0, -4);
      if (this.entries.has(storageKey)) continue;
      const bytes = await readFile(join(this.directory, filename));
      let title = '';
      let stateBytes = bytes.length;
      const document = new Y.Doc();
      try {
        const state = decodeStoredDocument(bytes).update;
        stateBytes = state.byteLength;
        Y.applyUpdate(document, state);
        title = documentTitle(document);
      } catch {
        /* Keep unreadable legacy records visible for administration. */
      } finally {
        document.destroy();
      }
      let docId: string | null = null;
      try {
        const history = JSON.parse(
          await readFile(
            join(this.directory, 'history', storageKey, 'index.json'),
            'utf8',
          ),
        ) as Array<{ docName?: unknown }>;
        const name = Array.isArray(history) ? history[0]?.docName : undefined;
        if (typeof name === 'string' && documentStorageKey(name) === storageKey)
          docId = name;
      } catch (error) {
        if (
          (error as NodeJS.ErrnoException).code !== 'ENOENT' &&
          !(error instanceof SyntaxError)
        )
          throw error;
      }
      this.entries.set(storageKey, {
        storageKey,
        docId,
        title,
        stateBytes,
        createdAt: null,
        updatedAt: Math.trunc(
          (await stat(join(this.directory, filename))).mtimeMs,
        ),
        deletedAt: null,
        purgedAt: null,
      });
      changed = true;
    }
    if (changed) await this.persist();
  }

  private async mutate(
    action: () => void,
    skipWhenClosed = false,
  ): Promise<void> {
    await this.ready();
    const task = this.pending.then(async () => {
      if (this.closed) {
        if (skipWhenClosed) return;
        throw new Error('document-catalog-closed');
      }
      action();
      await this.persist();
    });
    this.pending = task.catch(() => {});
    await task;
  }

  async register(
    docId: string,
    document: Y.Doc,
    savedBytes?: number,
  ): Promise<void> {
    const storageKey = documentStorageKey(docId);
    const title = documentTitle(document);
    await this.mutate(() => {
      this.requireActive(docId);
      const current = this.entries.get(storageKey);
      this.entries.set(storageKey, {
        storageKey,
        docId,
        title,
        stateBytes: savedBytes ?? current?.stateBytes ?? 0,
        createdAt: current ? current.createdAt : Date.now(),
        updatedAt:
          savedBytes !== undefined
            ? Date.now()
            : (current?.updatedAt ?? Date.now()),
        deletedAt: null,
        purgedAt: null,
      });
    }, true);
  }

  async markDeleted(
    storageKey: string,
    receipt?: MutationReceipt,
    guard?: () => void,
  ): Promise<CatalogDocument> {
    let deleted!: CatalogDocument;
    await this.mutate(() => {
      const entry = this.entries.get(storageKey);
      if (!entry) throw new Error('document-not-found');
      guard?.();
      deleted = {
        ...entry,
        title: '',
        deletedAt: entry.deletedAt ?? Date.now(),
        ...(receipt ? { deletionReceipt: receipt } : {}),
      };
      this.entries.set(storageKey, deleted);
    });
    return deleted;
  }

  async markPurged(storageKey: string): Promise<void> {
    await this.mutate(() => {
      const entry = this.entries.get(storageKey);
      if (entry?.deletedAt !== null && entry?.deletedAt !== undefined)
        this.entries.set(storageKey, {
          ...entry,
          stateBytes: 0,
          purgedAt: Date.now(),
        });
    });
  }
}
