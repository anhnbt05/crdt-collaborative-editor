import type {
  AdminDocumentList,
  AdminUserList,
  DeleteDocumentResult,
  DeleteUserResult,
  RevokeUserSessionsResult,
  UpdateAdminUserResult,
} from '../../../../shared/documentAdmin';
import type { AccessService } from '../ports/access';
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
  access?: AccessService;
}

export interface AdminDocumentQuery {
  q?: string;
  status?: string;
  page?: number;
  pageSize?: number;
}

export interface AdminUserQuery {
  q?: string;
  page?: number;
  pageSize?: number;
}

const isUserId = (value: string) => /^[a-f0-9-]{36}$/i.test(value);

export class DocumentAdminService {
  private readonly deletions = new Map<string, Promise<DeleteDocumentResult>>();
  constructor(private readonly dependencies: AdminDependencies) {}

  async list(query: AdminDocumentQuery = {}): Promise<AdminDocumentList> {
    const { catalog, sessions, access } = this.dependencies;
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
    const documents = (
      await Promise.all(
        entries.map(async (entry) => {
          const live = entry.docId ? sessions.findByDocumentId(entry.docId) : undefined;
          return {
            ...entry,
            title: entry.deletedAt === null && live ? live.title || entry.title : entry.title,
            owner: (await access?.ownerForKey(entry.storageKey)) ?? null,
            connectedUsers: entry.deletedAt === null ? (live?.connectedUsers ?? 0) : 0,
          };
        }),
      )
    )
      .filter(
        (entry) =>
          (status === 'all' || (status === 'active') === (entry.deletedAt === null)) &&
          (!q ||
            [
              entry.title,
              entry.docId || '',
              entry.storageKey,
              entry.owner?.name || '',
              entry.owner?.email || '',
            ].some((value) => value.toLocaleLowerCase('vi').includes(q))),
      )
      .sort(
        (a, b) =>
          (b.updatedAt ?? 0) - (a.updatedAt ?? 0) || a.storageKey.localeCompare(b.storageKey),
      );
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

  private async activeStorageKeys(): Promise<Set<string>> {
    const entries = await this.dependencies.catalog.list();
    return new Set(
      entries.filter((entry) => entry.deletedAt === null).map((entry) => entry.storageKey),
    );
  }

  async listUsers(query: AdminUserQuery = {}): Promise<AdminUserList> {
    const { access } = this.dependencies;
    const q = (query.q ?? '').trim().toLocaleLowerCase('vi');
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    if (
      !Number.isSafeInteger(page) ||
      page < 1 ||
      !Number.isSafeInteger(pageSize) ||
      pageSize < 1 ||
      pageSize > 100 ||
      q.length > 200
    )
      throw new DocumentAdminError('invalid-admin-query');
    if (!access) {
      return { totalUsers: 0, activeSessionUsers: 0, totalMatches: 0, page, pageSize, users: [] };
    }
    const allUsers = await access.listUsers(await this.activeStorageKeys());
    const filtered = allUsers
      .filter(
        (user) =>
          !q ||
          [user.name, user.email, user.id].some((value) =>
            value.toLocaleLowerCase('vi').includes(q),
          ),
      )
      .sort(
        (a, b) =>
          b.ownedDocuments - a.ownedDocuments ||
          a.name.localeCompare(b.name, 'vi') ||
          a.email.localeCompare(b.email),
      );
    return {
      totalUsers: allUsers.length,
      activeSessionUsers: allUsers.filter((user) => user.activeSessions > 0).length,
      totalMatches: filtered.length,
      page,
      pageSize,
      users: filtered.slice((page - 1) * pageSize, page * pageSize),
    };
  }

  async updateUser(
    userId: string,
    body: { name?: unknown; newPassword?: unknown },
  ): Promise<UpdateAdminUserResult> {
    if (!isUserId(userId)) throw new DocumentAdminError('invalid-user-id');
    const { access } = this.dependencies;
    if (!access) throw new DocumentAdminError('user-not-found');
    const user = await access.adminUpdateUser(userId, body, await this.activeStorageKeys());
    return { user };
  }

  async revokeUserSessions(userId: string): Promise<RevokeUserSessionsResult> {
    if (!isUserId(userId)) throw new DocumentAdminError('invalid-user-id');
    const { access } = this.dependencies;
    if (!access) throw new DocumentAdminError('user-not-found');
    return { revokedSessions: await access.adminRevokeUserSessions(userId) };
  }

  async deleteUser(userId: string, confirmation: unknown): Promise<DeleteUserResult> {
    if (!isUserId(userId)) throw new DocumentAdminError('invalid-user-id');
    const { access } = this.dependencies;
    if (!access) throw new DocumentAdminError('user-not-found');
    await access.adminDeleteUser(userId, confirmation, await this.activeStorageKeys());
    return { deleted: true };
  }
}
