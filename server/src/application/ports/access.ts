import type { Account, DocumentAccess, Role } from '../../../../shared/access';
import type { AdminUser } from '../../../../shared/documentAdmin';
import type { CommentQuery } from '../../../../shared/workspace';
import type {
  AiSharingSnapshot,
  SharingApproval,
} from '../../domain/aiSharing';

export interface AuthenticatedSession {
  account: Account;
  token: string;
}
type Awaitable<T> = T | Promise<T>;

export interface AccountReader {
  account(token: string): Awaitable<Account | null>;
}

export interface AccessService extends AccountReader {
  invalidate?(): void;
  token(cookie: string | undefined): string;
  register(
    body: Record<string, unknown>,
    previousToken: string,
  ): Promise<AuthenticatedSession>;
  login(
    body: Record<string, unknown>,
    previousToken: string,
  ): Promise<AuthenticatedSession>;
  logout(token: string): Awaitable<void>;
  update(token: string, body: Record<string, unknown>): Promise<Account>;
  create(token: string, title?: string, reservedId?: string): Awaitable<string>;
  roleForKey(key: string, token: string): Awaitable<Role | null>;
  require(
    name: string,
    token: string,
    action?: 'read' | 'edit' | 'comment' | 'owner',
  ): Awaitable<Role>;
  info(name: string, token: string): Awaitable<DocumentAccess>;
  sharing?(name: string, token: string): Awaitable<AiSharingSnapshot>;
  share(
    name: string,
    token: string,
    body: Record<string, unknown>,
    approval?: SharingApproval,
  ): Awaitable<DocumentAccess>;
  accept(
    name: string,
    token: string,
    secret: unknown,
  ): Awaitable<DocumentAccess>;
  comments(
    name: string,
    token: string,
    body?: Record<string, unknown>,
    query?: CommentQuery,
  ): Awaitable<unknown>;
  ownerForKey(key: string): Awaitable<Account | null>;
  listUsers(activeStorageKeys: Set<string>): Awaitable<AdminUser[]>;
  adminDeleteUser(
    userId: string,
    confirmation: unknown,
    activeStorageKeys: Set<string>,
  ): Awaitable<void>;
  retire?(key: string): Awaitable<void>;
}
