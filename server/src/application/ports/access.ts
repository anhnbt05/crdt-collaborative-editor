import type { Account, DocumentAccess, Role } from '../../../../shared/access';
import type { AdminUser } from '../../../../shared/documentAdmin';

export interface AuthenticatedSession { account: Account; token: string }

export interface AccessService {
  token(cookie: string | undefined): string;
  account(token: string): Account | null;
  register(body: Record<string, unknown>, previousToken: string): Promise<AuthenticatedSession>;
  login(body: Record<string, unknown>, previousToken: string): Promise<AuthenticatedSession>;
  logout(token: string): void;
  update(token: string, body: Record<string, unknown>): Promise<Account>;
  create(token: string): string;
  roleForKey(key: string, token: string): Role | null;
  require(name: string, token: string, action?: 'read' | 'edit' | 'comment' | 'owner'): Role;
  info(name: string, token: string): DocumentAccess;
  share(name: string, token: string, body: Record<string, unknown>): DocumentAccess;
  accept(name: string, token: string, secret: unknown): DocumentAccess;
  comments(name: string, token: string, body?: Record<string, unknown>): unknown;
  ownerForKey(key: string): Account | null;
  listUsers(activeStorageKeys: Set<string>): AdminUser[];
  adminUpdateUser(userId: string, body: { name?: unknown; newPassword?: unknown }, activeStorageKeys: Set<string>): Promise<AdminUser>;
  adminRevokeUserSessions(userId: string): number;
  adminDeleteUser(userId: string, confirmation: unknown, activeStorageKeys: Set<string>): void;
}
