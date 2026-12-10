import { createHash, timingSafeEqual } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import type { IncomingMessage } from 'node:http';
import type { Hocuspocus } from '@hocuspocus/server';
import { DocumentDeletedError, type AdminDocumentList, type DeleteDocumentResult } from '../../shared/documentAdmin';
import { DocumentCatalog, documentStorageKey, documentTitle, isStorageKey } from './documentCatalog';
import type { FileDocumentPersistence } from './persistence';
import type { FileImageStore } from './images';
import type { VersionHistoryService } from './versionHistory';
import { RequestError } from './security';

/** Temporary operator credential boundary; no user accounts or role system yet. */
export class AdminAccess {
  private readonly expected: Buffer | null;
  constructor(token?: string) {
    const normalized = token?.trim();
    if (token && (!normalized || normalized.length < 32)) throw new Error('CRDT_ADMIN_TOKEN must contain at least 32 characters');
    this.expected = normalized ? createHash('sha256').update(normalized).digest() : null;
  }
  require(request: IncomingMessage): void {
    if (!this.expected) throw new RequestError(404, 'admin-disabled');
    const authorization = request.headers.authorization || '';
    const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
    const received = createHash('sha256').update(token).digest();
    if (!token || !timingSafeEqual(received, this.expected)) throw new RequestError(401, 'admin-unauthorized');
  }
}

/** File adapter validates absolute cleanup targets before deleting document-owned directories. */
export class FileDocumentPurger {
  constructor(private readonly directory: string, private readonly persistence: FileDocumentPersistence, private readonly images: FileImageStore) {}
  async purge(storageKey: string): Promise<void> {
    if (!isStorageKey(storageKey)) throw new RequestError(400, 'invalid-storage-key');
    const root = resolve(this.directory);
    const history = resolve(root, 'history', storageKey);
    const contract = resolve(root, `${storageKey}.contract.json`);
    if (![history, contract].every((path) => path.startsWith(root + sep))) throw new Error('Invalid cleanup path');
    await this.persistence.removeStorageKey(storageKey);
    await this.images.removeStorageKey(storageKey);
    await rm(history, { recursive: true, force: true });
    await rm(contract, { force: true });
  }
}

interface AdminDependencies {
  catalog: DocumentCatalog;
  server: Hocuspocus;
  versions: Pick<VersionHistoryService, 'retire'>;
  purge: ((storageKey: string) => Promise<void>) | null;
  releaseCapacity: (storageKey: string) => Promise<void>;
}

export class DocumentAdminService {
  private readonly deletions = new Map<string, Promise<DeleteDocumentResult>>();
  constructor(private readonly dependencies: AdminDependencies) {}

  async list(parameters: URLSearchParams): Promise<AdminDocumentList> {
    const { catalog, server } = this.dependencies;
    const entries = await catalog.list();
    const q = (parameters.get('q') || '').trim().toLocaleLowerCase('vi');
    const status = parameters.get('status') || 'active';
    const page = Number(parameters.get('page') || 1);
    const pageSize = Number(parameters.get('pageSize') || 25);
    if (!['active', 'deleted', 'all'].includes(status) || !Number.isSafeInteger(page) || page < 1 ||
      !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100 || q.length > 200) throw new RequestError(400, 'invalid-admin-query');
    const documents = entries.map((entry) => {
      const live = entry.docId ? server.documents.get(entry.docId) : undefined;
      return { ...entry, title: entry.deletedAt === null && live ? documentTitle(live) || entry.title : entry.title,
        connectedUsers: entry.deletedAt === null ? live?.getConnectionsCount() ?? 0 : 0 };
    }).filter((entry) => (status === 'all' || (status === 'active') === (entry.deletedAt === null)) &&
      (!q || [entry.title, entry.docId || '', entry.storageKey].some((value) => value.toLocaleLowerCase('vi').includes(q))))
      .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0) || a.storageKey.localeCompare(b.storageKey));
    const deletedCount = entries.filter((entry) => entry.deletedAt !== null).length;
    return { totalCreated: entries.length, activeCount: entries.length - deletedCount, deletedCount,
      totalMatches: documents.length, page, pageSize, documents: documents.slice((page - 1) * pageSize, page * pageSize) };
  }

  async delete(storageKey: string, confirmation: unknown): Promise<DeleteDocumentResult> {
    if (!isStorageKey(storageKey)) throw new RequestError(400, 'invalid-storage-key');
    const { catalog, server, versions, purge, releaseCapacity } = this.dependencies;
    const entry = (await catalog.list()).find((entry) => entry.storageKey === storageKey);
    if (!entry) throw new RequestError(404, 'document-not-found');
    if (confirmation !== (entry.docId || entry.storageKey)) throw new RequestError(400, 'delete-confirmation-required');
    if (!purge) throw new RequestError(501, 'admin-storage-not-supported');
    const existing = this.deletions.get(storageKey);
    if (existing) return existing;
    const task = (async (): Promise<DeleteDocumentResult> => {
      await catalog.markDeleted(storageKey);
      const live = [...server.documents.values()].find((document) => documentStorageKey(document.name) === storageKey);
      live?.getConnections().forEach((connection) => {
        connection.readOnly = true;
        connection.close(new DocumentDeletedError());
      });
      try {
        await releaseCapacity(storageKey);
        const docId = live?.name || entry.docId;
        if (docId) await versions.retire(docId, () => purge(storageKey));
        else await purge(storageKey);
        if (live) await server.unloadDocument(live);
        await catalog.markPurged(storageKey);
        return { deleted: true, cleanupPending: false };
      } catch {
        // The persisted tombstone remains authoritative even when cleanup must be retried.
        return { deleted: true, cleanupPending: true };
      }
    })();
    this.deletions.set(storageKey, task);
    try { return await task; }
    finally { if (this.deletions.get(storageKey) === task) this.deletions.delete(storageKey); }
  }
}
