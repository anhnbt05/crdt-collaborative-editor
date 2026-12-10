import type { AdminDocumentList, DeleteDocumentResult } from '../../../../shared/documentAdmin';
import type { DocumentCatalogPort } from '../ports/documentCatalog';
import type { CollaborationSessions } from '../ports/collaborationSessions';
import { isStorageKey } from '../../domain/documentCatalog';
import type { VersionHistoryService } from './versionHistory';
import { DocumentAdminError } from '../../domain/documentAdminErrors';

interface AdminDependencies {
  catalog: DocumentCatalogPort;
  sessions: CollaborationSessions;
  versions: Pick<VersionHistoryService<unknown>, 'retire'>;
  purge: ((storageKey: string) => Promise<void>) | null;
  releaseCapacity: (storageKey: string) => Promise<void>;
}

export interface AdminDocumentQuery {
  q?: string;
  status?: string;
  page?: number;
  pageSize?: number;
}

export class DocumentAdminService {
  private readonly deletions = new Map<string, Promise<DeleteDocumentResult>>();
  constructor(private readonly dependencies: AdminDependencies) {}

  async list(query: AdminDocumentQuery = {}): Promise<AdminDocumentList> {
    const { catalog, sessions } = this.dependencies;
    const entries = await catalog.list();
    const q = (query.q ?? '').trim().toLocaleLowerCase('vi');
    const status = query.status ?? 'active';
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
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
        const live = entry.docId ? sessions.findByDocumentId(entry.docId) : undefined;
        return {
          ...entry,
          title: entry.deletedAt === null && live ? live.title || entry.title : entry.title,
          connectedUsers: entry.deletedAt === null ? (live?.connectedUsers ?? 0) : 0,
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
    const { catalog, sessions, versions, purge, releaseCapacity } = this.dependencies;
    const entry = (await catalog.list()).find((entry) => entry.storageKey === storageKey);
    if (!entry) throw new DocumentAdminError('document-not-found');
    if (confirmation !== (entry.docId || entry.storageKey))
      throw new DocumentAdminError('delete-confirmation-required');
    if (!purge) throw new DocumentAdminError('admin-storage-not-supported');
    const existing = this.deletions.get(storageKey);
    if (existing) return existing;
    const task = (async (): Promise<DeleteDocumentResult> => {
      await catalog.markDeleted(storageKey);
      const live = sessions.findByStorageKey(storageKey);
      live?.disconnectForDeletion();
      try {
        await releaseCapacity(storageKey);
        const docId = live?.docId || entry.docId;
        if (docId) await versions.retire(docId, () => purge(storageKey));
        else await purge(storageKey);
        await live?.unload();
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
