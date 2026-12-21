import type { Account } from './access';

export const DOCUMENT_DELETED_CLOSE_CODE = 4411;

export class DocumentDeletedError extends Error {
  readonly code = DOCUMENT_DELETED_CLOSE_CODE;
  readonly reason = 'document-deleted';
  constructor() {
    super('document-deleted');
  }
}

export interface AdminDocument {
  storageKey: string;
  docId: string | null;
  title: string;
  owner: Account | null;
  createdAt: number | null;
  updatedAt: number | null;
  deletedAt: number | null;
  purgedAt: number | null;
  stateBytes: number;
  connectedUsers: number;
}

export interface AdminDocumentList {
  totalCreated: number;
  activeCount: number;
  deletedCount: number;
  totalMatches: number;
  page: number;
  pageSize: number;
  documents: AdminDocument[];
}

export interface DeleteDocumentResult {
  deleted: true;
  cleanupPending: boolean;
}

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  systemRole?: 'user' | 'admin';
  username?: string | null;
  ownedDocuments: number;
  collaboratingDocuments: number;
  activeSessions: number;
}

export interface AdminUserList {
  totalUsers: number;
  activeSessionUsers: number;
  totalMatches: number;
  page: number;
  pageSize: number;
  users: AdminUser[];
}

export interface UpdateAdminUserResult {
  user: AdminUser;
}

export interface RevokeUserSessionsResult {
  revokedSessions: number;
}

export interface DeleteUserResult {
  deleted: true;
}
