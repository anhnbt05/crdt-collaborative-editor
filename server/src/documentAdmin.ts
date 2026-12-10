import type { Hocuspocus } from '@hocuspocus/server';
import { DocumentDeletedError, type AdminDocumentList, type DeleteDocumentResult } from '../../shared/documentAdmin';
import { DocumentCatalog, documentStorageKey, documentTitle, isStorageKey } from './documentCatalog';
import type { VersionHistoryService } from './versionHistory';
import { DocumentAdminError } from './documentAdminErrors';

interface AdminDependencies {
  catalog: Pick<DocumentCatalog, 'list' | 'markDeleted' | 'markPurged'>;
  server: Pick<Hocuspocus, 'documents' | 'unloadDocument'>;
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
    if (
      !['active', 'deleted', 'all'].includes(status) ||
      !Number.isSafeInteger(page) ||
      page < 1 ||
      !Number.isSafeInteger(pageSize) ||
      pageSize < 1 ||
      pageSize > 100 ||
      q.length > 200
    )
      throw new DocumentAdminError('invalid-admin-query');
    const documents = entries
      .map((entry) => {
        const live = entry.docId ? server.documents.get(entry.docId) : undefined;
        return {
          ...entry,
          title: entry.deletedAt === null && live ? documentTitle(live) || entry.title : entry.title,
          connectedUsers: entry.deletedAt === null ? (live?.getConnectionsCount() ?? 0) : 0,
        };
      })
      .filter(
        (entry) =>
          (status === 'all' || (status === 'active') === (entry.deletedAt === null)) &&
          (!q ||
            [entry.title, entry.docId || '', entry.storageKey].some((value) =>
              value.toLocaleLowerCase('vi').includes(q),
            )),
      )
      .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0) || a.storageKey.localeCompare(b.storageKey));
    const deletedCount = entries.filter((entry) => entry.deletedAt !== null).length;
    return {
      totalCreated: entries.length,
      activeCount: entries.length - deletedCount,
      deletedCount,
      totalMatches: documents.length,
      page,
      pageSize,
      documents: documents.slice((page - 1) * pageSize, page * pageSize),
    };
  }

  async delete(storageKey: string, confirmation: unknown): Promise<DeleteDocumentResult> {
    if (!isStorageKey(storageKey)) throw new DocumentAdminError('invalid-storage-key');
    const { catalog, server, versions, purge, releaseCapacity } = this.dependencies;
    const entry = (await catalog.list()).find((entry) => entry.storageKey === storageKey);
    if (!entry) throw new DocumentAdminError('document-not-found');
    if (confirmation !== (entry.docId || entry.storageKey))
      throw new DocumentAdminError('delete-confirmation-required');
    if (!purge) throw new DocumentAdminError('admin-storage-not-supported');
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
    try {
      return await task;
    } finally {
      if (this.deletions.get(storageKey) === task) this.deletions.delete(storageKey);
    }
  }
}
