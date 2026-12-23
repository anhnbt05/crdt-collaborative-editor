import {
  createHash,
  randomBytes,
  randomUUID,
  scrypt,
  timingSafeEqual,
} from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  canComment,
  canEdit,
  isSharedRole,
  type Account,
  type Role,
  type SharedRole,
  type DocumentAccess,
} from '../../../../shared/access';
import { documentStorageKey } from '../persistence/documentStorageKey';
import { RequestError } from '../../domain/requestError';
import { DocumentAdminError } from '../../domain/documentAdminErrors';
import type { AdminUser } from '../../../../shared/documentAdmin';
import type {
  AccessService,
  AuthenticatedSession,
} from '../../application/ports/access';
import type { SharingApproval } from '../../domain/aiSharing';
import type { MutationReceipt } from '../../domain/mutationReceipt';
import { sharingSnapshot } from './sharingSnapshot';

type User = Account & { password: string };
type Comment = { id: string; author: string; text: string; createdAt: number };
type Invitation = {
  email: string;
  role: SharedRole;
  hash: string;
  expires: number;
};
type Entry = {
  legacy?: boolean;
  invitations?: Invitation[];
  name: string;
  owner: string;
  collaborators: { id: string; role: SharedRole }[];
  linkRole: SharedRole | null;
  comments: Comment[];
};
type State = {
  users: User[];
  sessions: { hash: string; user: string; expires: number }[];
  documents: Entry[];
  aiSharingReceipts?: MutationReceipt[];
};
const hash = (value: string) =>
  createHash('sha256').update(value).digest('hex');
const emailOf = (value: unknown) =>
  typeof value === 'string' ? value.trim().toLowerCase() : '';
const accountOf = ({ id, email, name }: User): Account => ({ id, email, name });
const lifetime = 7 * 24 * 60 * 60 * 1000;
const denied = () => new RequestError(403, 'access-denied');
async function passwordHash(
  password: string,
  salt = randomBytes(16).toString('hex'),
): Promise<string> {
  const key = await new Promise<Buffer>((resolve, reject) => {
    scrypt(
      password,
      salt,
      64,
      { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
      (error, derived) => {
        if (error) reject(error);
        else resolve(derived);
      },
    );
  });
  return `scrypt-v1:${salt}:${key.toString('hex')}`;
}
function passwordValue(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 256)
    throw new RequestError(400, 'invalid-password');
  return value;
}
function nameValue(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 80)
    throw new RequestError(400, 'invalid-name');
  return value.trim();
}

/** Single-process durable access metadata; atomic replacement precedes publication. */
export class FileAccessService implements AccessService {
  private state: State;
  private readonly file: string;
  private byStorageKey = new Map<string, Entry>();
  constructor(directory: string) {
    mkdirSync(directory, { recursive: true });
    this.file = join(directory, 'access.json');
    try {
      this.state = JSON.parse(readFileSync(this.file, 'utf8'));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      this.state = { users: [], sessions: [], documents: [] };
    }
    this.indexDocuments();
  }
  private indexDocuments() {
    this.byStorageKey = new Map(
      this.state.documents.map((document) => [
        documentStorageKey(document.name),
        document,
      ]),
    );
  }
  private mutate<T>(change: (state: State) => T): T {
    const next = structuredClone(this.state);
    const result = change(next);
    const temp = `${this.file}.tmp`;
    writeFileSync(temp, JSON.stringify(next), { mode: 0o600 });
    renameSync(temp, this.file);
    this.state = next;
    this.indexDocuments();
    return result;
  }
  token(cookie: string | undefined): string {
    return (
      /(?:^|;\s*)syncwrite_session=([a-f0-9]{64})(?:;|$)/.exec(
        cookie ?? '',
      )?.[1] || ''
    );
  }
  account(token: string): Account | null {
    if (!token) return null;
    const digest = hash(token);
    const session = this.state.sessions.find(
      (s) => s.hash === digest && s.expires > Date.now(),
    );
    const user = this.state.users.find((u) => u.id === session?.user);
    return user ? accountOf(user) : null;
  }
  requireAccount(token: string): Account {
    const user = this.account(token);
    if (!user) throw new RequestError(401, 'login-required');
    return user;
  }
  async register(
    body: Record<string, unknown>,
    previousToken: string,
  ): Promise<AuthenticatedSession> {
    const email = emailOf(body.email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254)
      throw new RequestError(400, 'invalid-email');
    const name = nameValue(body.name);
    const password = passwordValue(body.password);
    if (this.state.users.some((u) => u.email === email))
      throw new RequestError(409, 'email-in-use');
    const user = {
      id: randomUUID(),
      email,
      name,
      password: await passwordHash(password),
    };
    return this.mutate((s) => {
      if (s.users.some((existing) => existing.email === email))
        throw new RequestError(409, 'email-in-use');
      s.users.push(user);
      return this.issueSession(s, user, previousToken);
    });
  }
  private async verifyPassword(
    email: string,
    password: unknown,
  ): Promise<User> {
    const input = passwordValue(password);
    const user = this.state.users.find(
      (candidate) => candidate.email === email,
    );
    const salt =
      user?.password.split(':')[1] ?? '00000000000000000000000000000000';
    const calculated = await passwordHash(input, salt);
    const current = this.state.users.find(
      (candidate) => candidate.id === user?.id,
    );
    if (
      !current ||
      current.password.length !== calculated.length ||
      !timingSafeEqual(Buffer.from(calculated), Buffer.from(current.password))
    ) {
      throw new RequestError(401, 'invalid-credentials');
    }
    return current;
  }
  async login(
    body: Record<string, unknown>,
    previousToken: string,
  ): Promise<AuthenticatedSession> {
    const verified = await this.verifyPassword(
      emailOf(body.email),
      body.password,
    );
    return this.mutate((state) => {
      const current = state.users.find((user) => user.id === verified.id);
      if (!current || current.password !== verified.password)
        throw new RequestError(401, 'invalid-credentials');
      return this.issueSession(state, current, previousToken);
    });
  }
  private issueSession(
    state: State,
    user: User,
    previousToken: string,
  ): AuthenticatedSession {
    const token = randomBytes(32).toString('hex');
    const previousHash = hash(previousToken);
    state.sessions = state.sessions.filter(
      (session) =>
        session.expires > Date.now() && session.hash !== previousHash,
    );
    state.sessions.push({
      hash: hash(token),
      user: user.id,
      expires: Date.now() + lifetime,
    });
    return { account: accountOf(user), token };
  }
  logout(token: string) {
    const digest = hash(token);
    if (!this.state.sessions.some((session) => session.hash === digest)) return;
    this.mutate((state) => {
      state.sessions = state.sessions.filter(
        (session) => session.hash !== digest,
      );
    });
  }
  async update(token: string, body: Record<string, unknown>): Promise<Account> {
    const account = this.requireAccount(token);
    const name = nameValue(body.name);
    const previous =
      body.newPassword === undefined
        ? null
        : await this.verifyPassword(account.email, body.password);
    const password = previous
      ? await passwordHash(passwordValue(body.newPassword))
      : null;
    this.requireAccount(token);
    return this.mutate((s) => {
      const user = s.users.find((candidate) => candidate.id === account.id)!;
      user.name = name;
      if (previous && password) {
        if (previous.password !== user.password)
          throw new RequestError(409, 'password-changed');
        user.password = password;
        s.sessions = s.sessions.filter(
          (session) => session.user !== user.id || session.hash === hash(token),
        );
      }
      return accountOf(user);
    });
  }
  create(token: string, _title?: string, reservedId?: string): string {
    const user = this.requireAccount(token);
    const name = reservedId ?? randomUUID();
    const existing = this.state.documents.find((doc) => doc.name === name);
    if (existing) {
      if (existing.owner !== user.id)
        throw new RequestError(403, 'access-denied');
      return name;
    }
    this.mutate((s) =>
      s.documents.push({
        name,
        owner: user.id,
        collaborators: [],
        linkRole: null,
        comments: [],
      }),
    );
    return name;
  }
  /** Operator-only migration, called with the server stopped. */
  assignLegacy(name: string, email: string) {
    const owner = this.state.users.find((u) => u.email === emailOf(email));
    if (!owner || this.state.documents.some((d) => d.name === name))
      throw new Error('Unknown owner or document already assigned');
    this.mutate((s) =>
      s.documents.push({
        name,
        owner: owner.id,
        legacy: true,
        collaborators: [],
        linkRole: null,
        comments: [],
      }),
    );
  }
  retire(key: string): void {
    if (
      !this.state.documents.some(
        (document) => documentStorageKey(document.name) === key,
      )
    )
      return;
    this.mutate((state) => {
      const entry = state.documents.find(
        (document) => documentStorageKey(document.name) === key,
      )!;
      entry.collaborators = [];
      entry.invitations = [];
      entry.comments = [];
      entry.linkRole = null;
    });
  }
  roleForKey(key: string, token: string): Role | null {
    const entry = this.byStorageKey.get(key);
    const user = this.account(token);
    if (!entry) return null;
    if (entry.owner === user?.id) return 'owner';
    const direct = entry.collaborators.find((c) => c.id === user?.id)?.role;
    const roles: SharedRole[] = ['editor', 'commenter', 'viewer'];
    return (
      roles.find((role) => role === direct || role === entry.linkRole) ?? null
    );
  }
  require(
    name: string,
    token: string,
    action: 'read' | 'edit' | 'comment' | 'owner' = 'read',
  ): Role {
    const role = this.roleForKey(documentStorageKey(name), token);
    if (
      !role ||
      (action === 'edit' && !canEdit(role)) ||
      (action === 'comment' && !canComment(role)) ||
      (action === 'owner' && role !== 'owner')
    )
      throw denied();
    return role;
  }
  info(name: string, token: string): DocumentAccess {
    const role = this.require(name, token);
    if (role !== 'owner') return { role };
    const entry = this.state.documents.find((d) => d.name === name)!;
    return {
      role,
      legacyDrafts: entry.legacy === true,
      owner: accountOf(this.state.users.find((u) => u.id === entry.owner)!),
      linkRole: entry.linkRole,
      invitations: (entry.invitations ?? [])
        .filter((i) => i.expires > Date.now())
        .map(({ email, role, expires }) => ({ email, role, expires })),
      collaborators: entry.collaborators.map((c) => ({
        account: accountOf(this.state.users.find((u) => u.id === c.id)!),
        role: c.role,
      })),
    };
  }
  sharing(name: string, token: string) {
    return sharingSnapshot(name, this.info(name, token));
  }
  share(
    name: string,
    token: string,
    body: Record<string, unknown>,
    approval?: SharingApproval,
  ) {
    this.require(name, token, 'owner');
    const actor = this.requireAccount(token);
    const invitationToken = this.mutate((s) => {
      if (approval) {
        if (approval.receipt.actor !== actor.id) throw denied();
        const existing = (s.aiSharingReceipts ?? []).find(
          (item) => item.actor === actor.id && item.id === approval.receipt.id,
        );
        if (existing) {
          if (existing.fingerprint !== approval.receipt.fingerprint)
            throw new RequestError(409, 'action_payload_changed');
          return undefined;
        }
        if (this.sharing(name, token).revision !== approval.expectedRevision)
          throw new RequestError(409, 'document_changed');
      }
      const finish = (secret?: string) => {
        if (approval)
          s.aiSharingReceipts = [
            ...(s.aiSharingReceipts ?? []).filter(
              (item) => item.expiresAt > Date.now(),
            ),
            approval.receipt,
          ];
        return secret;
      };
      const entry = s.documents.find((d) => d.name === name)!;
      if ('linkRole' in body) {
        if (body.linkRole !== null && !isSharedRole(body.linkRole))
          throw new RequestError(400, 'invalid-role');
        entry.linkRole = body.linkRole;
        return finish();
      }
      const email = emailOf(body.email);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254)
        throw new RequestError(400, 'invalid-email');
      const user = s.users.find((u) => u.email === email);
      if (entry.owner === user?.id)
        throw new RequestError(400, 'invalid-collaborator');
      if (body.role !== null && !isSharedRole(body.role))
        throw new RequestError(400, 'invalid-role');
      const existing = entry.collaborators.find((c) => c.id === user?.id);
      entry.invitations = (entry.invitations ?? []).filter(
        (i) => i.email !== email && i.expires > Date.now(),
      );
      if (existing) {
        entry.collaborators = entry.collaborators.filter((c) => c !== existing);
        if (body.role)
          entry.collaborators.push({
            id: existing.id,
            role: body.role as SharedRole,
          });
        return finish();
      }
      if (!body.role) return finish();
      const secret = randomBytes(32).toString('hex');
      entry.invitations.push({
        email,
        role: body.role as SharedRole,
        hash: hash(secret),
        expires: Date.now() + lifetime,
      });
      return finish(secret);
    });
    return {
      ...this.info(name, token),
      ...(invitationToken ? { invitationToken } : {}),
    };
  }
  accept(name: string, token: string, secret: unknown): DocumentAccess {
    const account = this.requireAccount(token);
    if (typeof secret !== 'string' || !/^[a-f0-9]{64}$/.test(secret))
      throw denied();
    this.mutate((s) => {
      const entry = s.documents.find((d) => d.name === name);
      const invitation = entry?.invitations?.find(
        (i) =>
          i.hash === hash(secret) &&
          i.email === account.email &&
          i.expires > Date.now(),
      );
      if (!entry || !invitation || entry.owner === account.id) throw denied();
      entry.invitations = entry.invitations?.filter((i) => i !== invitation);
      entry.collaborators = entry.collaborators.filter(
        (c) => c.id !== account.id,
      );
      entry.collaborators.push({ id: account.id, role: invitation.role });
    });
    return this.info(name, token);
  }
  comments(name: string, token: string, body?: Record<string, unknown>) {
    this.require(name, token, body ? 'comment' : 'read');
    if (body) {
      const user = this.account(token);
      const text = typeof body.text === 'string' ? body.text.trim() : '';
      if (!text || text.length > 4000)
        throw new RequestError(400, 'invalid-comment');
      this.mutate((s) =>
        s.documents
          .find((d) => d.name === name)!
          .comments.push({
            id: randomUUID(),
            author: user?.name ?? 'Khách',
            text,
            createdAt: Date.now(),
          }),
      );
    }
    return this.state.documents.find((d) => d.name === name)!.comments;
  }

  private toAdminUser(
    user: User,
    state: State,
    activeStorageKeys: Set<string>,
    now = Date.now(),
  ): AdminUser {
    let ownedDocuments = 0;
    let collaboratingDocuments = 0;
    for (const doc of state.documents) {
      if (!activeStorageKeys.has(documentStorageKey(doc.name))) continue;
      if (doc.owner === user.id) ownedDocuments += 1;
      else if (doc.collaborators.some((c) => c.id === user.id))
        collaboratingDocuments += 1;
    }
    const activeSessions = state.sessions.filter(
      (s) => s.user === user.id && s.expires > now,
    ).length;
    return {
      ...accountOf(user),
      ownedDocuments,
      collaboratingDocuments,
      activeSessions,
    };
  }

  ownerForKey(key: string): Account | null {
    const entry = this.byStorageKey.get(key);
    if (!entry) return null;
    const owner = this.state.users.find((u) => u.id === entry.owner);
    return owner ? accountOf(owner) : null;
  }

  listUsers(activeStorageKeys: Set<string>): AdminUser[] {
    const now = Date.now();
    return this.state.users.map((user) =>
      this.toAdminUser(user, this.state, activeStorageKeys, now),
    );
  }

  adminDeleteUser(
    userId: string,
    confirmation: unknown,
    activeStorageKeys: Set<string>,
  ): void {
    const existing = this.state.users.find((u) => u.id === userId);
    if (!existing) throw new DocumentAdminError('user-not-found');
    if (
      typeof confirmation !== 'string' ||
      confirmation.trim().toLowerCase() !== existing.email
    ) {
      throw new DocumentAdminError('delete-confirmation-required');
    }
    this.mutate((state) => {
      const user = state.users.find((u) => u.id === userId);
      if (!user) throw new DocumentAdminError('user-not-found');
      const ownsActive = state.documents.some(
        (doc) =>
          doc.owner === userId &&
          activeStorageKeys.has(documentStorageKey(doc.name)),
      );
      if (ownsActive) throw new DocumentAdminError('user-has-active-documents');
      state.users = state.users.filter((u) => u.id !== userId);
      state.sessions = state.sessions.filter((s) => s.user !== userId);
      state.documents = state.documents
        .filter((doc) => doc.owner !== userId)
        .map((doc) => ({
          ...doc,
          collaborators: doc.collaborators.filter((c) => c.id !== userId),
        }));
    });
  }
}
