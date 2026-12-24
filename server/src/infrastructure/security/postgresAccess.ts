import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { and, eq, gt, inArray, isNull } from 'drizzle-orm';
import { credentialPolicy } from '../../../../shared/credentials';
import {
  roleAllows,
  strongestSharedRole,
  isSharedRole,
  type Account,
  type DocumentAccess,
  type Role,
  type SharedRole,
} from '../../../../shared/access';
import type { AdminUser } from '../../../../shared/documentAdmin';
import type { AccessService } from '../../application/ports/access';
import { RequestError } from '../../domain/requestError';
import { DocumentAdminError } from '../../domain/documentAdminErrors';
import { documentStorageKey } from '../persistence/documentStorageKey';
import type { Database } from '../database/connection';
import {
  comments,
  documentMembers,
  documents,
  documentSearch,
  emailOutbox,
  invitations,
  session,
  user,
  aiSharingReceipts,
} from '../database/schema';
import type { ManagedAuth } from './managedAuth';
import { invitationEmail } from '../mail/messages';
import {
  requireAccount,
  requireWorkspaceAccount,
} from '../../application/services/requireAccount';
import { ensurePersonalWorkspace } from '../persistence/personalWorkspace';
import { commentPage } from '../persistence/commentPages';
import type { CommentQuery } from '../../../../shared/workspace';
import type { SharingApproval } from '../../domain/aiSharing';
import { sharingSnapshot } from './sharingSnapshot';

const digest = (value: string) =>
  createHash('sha256').update(value).digest('hex');
const denied = () => new RequestError(403, 'access-denied');
const accountOf = (value: {
  id: string;
  name: string;
  email: string;
  systemRole?: string;
  username?: string | null;
}): Account => ({
  id: value.id,
  name: value.name,
  email: value.email,
  systemRole: value.systemRole === 'admin' ? 'admin' : 'user',
  username: value.username ?? null,
});
const displayName = (value: unknown) => {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.trim().length > credentialPolicy.name.maxLength
  )
    throw new RequestError(400, 'invalid-name');
  return value.trim();
};

/** SQL-backed document permissions; account identity is delegated to Better Auth. */
export class PostgresAccessService implements AccessService {
  private readonly accounts = new Map<
    string,
    { value: Account | null; expires: number }
  >();
  private readonly roles = new Map<
    string,
    { value: Role | null; expires: number }
  >();
  private revision = 0;
  constructor(
    readonly db: Database,
    readonly identity: ManagedAuth,
    private readonly emailQueued: () => void = () => {},
  ) {}
  invalidate() {
    this.revision++;
    this.accounts.clear();
    this.roles.clear();
  }
  token(cookie: string | undefined) {
    return cookie || '';
  }
  async requireAdministrator(cookie: string): Promise<Account> {
    if (!cookie) throw new RequestError(401, 'login-required');
    // Privileged requests deliberately bypass the document/account authorization caches.
    const result = await this.identity.auth.api.getSession({
      headers: new Headers({ cookie }),
    });
    if (!result?.user.emailVerified)
      throw new RequestError(401, 'login-required');
    if (result.user.systemRole !== 'admin')
      throw new RequestError(403, 'admin-forbidden');
    return accountOf(result.user);
  }
  async account(cookie: string): Promise<Account | null> {
    if (!cookie) return null;
    const key = digest(cookie);
    const cached = this.accounts.get(key);
    if (cached && cached.expires > Date.now()) return cached.value;
    const revision = this.revision;
    const result = await this.identity.auth.api.getSession({
      headers: new Headers({ cookie }),
    });
    if (revision !== this.revision) return this.account(cookie);
    const value = result?.user.emailVerified ? accountOf(result.user) : null;
    if (this.accounts.size >= 4096) this.accounts.clear();
    this.accounts.set(key, {
      value,
      expires: Math.min(
        Date.now() + 1000,
        result?.session.expiresAt.getTime() ?? Infinity,
      ),
    });
    return value;
  }
  // Native auth routes own cookies and verification. Legacy JSON endpoints cannot bypass them.
  async register(): Promise<never> {
    throw new RequestError(404, 'not-found');
  }
  async login(): Promise<never> {
    throw new RequestError(404, 'not-found');
  }
  async logout(cookie: string) {
    await this.identity.auth.api.signOut({ headers: new Headers({ cookie }) });
    this.invalidate();
  }
  async update(cookie: string, body: Record<string, unknown>) {
    const headers = new Headers({ cookie });
    const name = displayName(body.name);
    if (body.newPassword !== undefined) {
      if (
        typeof body.password !== 'string' ||
        typeof body.newPassword !== 'string'
      )
        throw new RequestError(400, 'invalid-password');
      try {
        await this.identity.auth.api.changePassword({
          headers,
          body: {
            currentPassword: body.password,
            newPassword: body.newPassword,
            revokeOtherSessions: true,
          },
        });
      } catch {
        throw new RequestError(400, 'invalid-credentials');
      }
    }
    await this.identity.auth.api.updateUser({ headers, body: { name } });
    this.invalidate();
    return requireAccount(this, cookie);
  }
  async create(
    cookie: string,
    title = 'Tài liệu chưa đặt tên',
    reservedId?: string,
  ) {
    const owner = await requireWorkspaceAccount(this, cookie);
    const workspace = await ensurePersonalWorkspace(this.db, owner);
    const id = reservedId ?? randomUUID();
    await this.db
      .insert(documents)
      .values({
        id,
        storageKey: documentStorageKey(id),
        workspaceId: workspace.id,
        ownerId: owner.id,
        title: displayName(title),
      })
      .onConflictDoNothing();
    const [created] = await this.db
      .select()
      .from(documents)
      .where(eq(documents.id, id));
    if (!created || created.ownerId !== owner.id || created.deletedAt)
      throw denied();
    return id;
  }
  async roleForKey(key: string, cookie: string): Promise<Role | null> {
    const cacheKey = `${key}:${digest(cookie)}`;
    const cached = this.roles.get(cacheKey);
    if (cached && cached.expires > Date.now()) return cached.value;
    const revision = this.revision;
    const actor = await this.account(cookie);
    const [doc] = await this.db
      .select()
      .from(documents)
      .where(eq(documents.storageKey, key));
    if (!doc) return null;
    const [membership] =
      actor && doc.ownerId !== actor.id && !doc.deletedAt
        ? await this.db
            .select()
            .from(documentMembers)
            .where(
              and(
                eq(documentMembers.documentId, doc.id),
                eq(documentMembers.userId, actor.id),
              ),
            )
        : [];
    if (revision !== this.revision) return this.roleForKey(key, cookie);
    const value =
      doc.ownerId === actor?.id
        ? 'owner'
        : doc.deletedAt
          ? null
          : strongestSharedRole(
              membership?.role as SharedRole | undefined,
              doc.linkRole as SharedRole | null,
            );
    if (this.roles.size >= 4096) this.roles.clear();
    this.roles.set(cacheKey, {
      value,
      expires: Math.min(
        Date.now() + 1000,
        this.accounts.get(digest(cookie))?.expires ?? Infinity,
      ),
    });
    return value;
  }
  async require(
    name: string,
    cookie: string,
    action: 'read' | 'edit' | 'comment' | 'owner' = 'read',
  ): Promise<Role> {
    const role = await this.roleForKey(documentStorageKey(name), cookie);
    if (!role || !roleAllows(role, action)) throw denied();
    return role;
  }
  async info(name: string, cookie: string): Promise<DocumentAccess> {
    const role = await this.require(name, cookie);
    if (role !== 'owner') return { role };
    const [doc] = await this.db
      .select()
      .from(documents)
      .where(eq(documents.id, name));
    const [owner] = await this.db
      .select()
      .from(user)
      .where(eq(user.id, doc.ownerId));
    const members = await this.db
      .select({
        account: { id: user.id, name: user.name, email: user.email },
        role: documentMembers.role,
      })
      .from(documentMembers)
      .innerJoin(user, eq(user.id, documentMembers.userId))
      .where(eq(documentMembers.documentId, name));
    const pending = await this.db
      .select({
        email: invitations.email,
        role: invitations.role,
        expiresAt: invitations.expiresAt,
        delivery: emailOutbox.status,
      })
      .from(invitations)
      .leftJoin(emailOutbox, eq(emailOutbox.id, invitations.id))
      .where(
        and(
          eq(invitations.documentId, name),
          gt(invitations.expiresAt, new Date()),
        ),
      );
    return {
      role,
      owner: accountOf(owner),
      legacyDrafts: doc.legacy,
      linkRole: doc.linkRole as SharedRole | null,
      collaborators: members.map((m) => ({
        account: m.account,
        role: m.role as SharedRole,
      })),
      invitations: pending.map((i) => ({
        email: i.email,
        role: i.role as SharedRole,
        expires: i.expiresAt.getTime(),
        delivery: (i.delivery || 'disabled') as NonNullable<
          DocumentAccess['invitations']
        >[number]['delivery'],
      })),
    };
  }
  async sharing(name: string, cookie: string) {
    return sharingSnapshot(name, await this.info(name, cookie));
  }
  async share(
    name: string,
    cookie: string,
    body: Record<string, unknown>,
    approval?: SharingApproval,
  ) {
    await this.require(name, cookie, 'owner');
    const owner = await requireAccount(this, cookie);
    let secret: string | undefined;
    const notify = body.notify !== false;
    let queued = false;
    await this.db.transaction(async (tx) => {
      const [doc] = await tx
        .select()
        .from(documents)
        .where(and(eq(documents.id, name), isNull(documents.deletedAt)))
        .for('update');
      if (!doc || doc.ownerId !== owner.id) throw denied();
      if (approval) {
        if (approval.receipt.actor !== owner.id) throw denied();
        const [existing] = await tx
          .select()
          .from(aiSharingReceipts)
          .where(
            and(
              eq(aiSharingReceipts.actorId, owner.id),
              eq(aiSharingReceipts.actionId, approval.receipt.id),
            ),
          );
        if (existing) {
          if (existing.fingerprint !== approval.receipt.fingerprint)
            throw new RequestError(409, 'action_payload_changed');
          return;
        }
        const members = await tx
          .select({
            account: { id: user.id, email: user.email, name: user.name },
            role: documentMembers.role,
          })
          .from(documentMembers)
          .innerJoin(user, eq(user.id, documentMembers.userId))
          .where(eq(documentMembers.documentId, name));
        const pending = await tx
          .select()
          .from(invitations)
          .where(
            and(
              eq(invitations.documentId, name),
              gt(invitations.expiresAt, new Date()),
            ),
          );
        const current = sharingSnapshot(name, {
          role: 'owner',
          linkRole: doc.linkRole as SharedRole | null,
          collaborators: members as DocumentAccess['collaborators'],
          invitations: pending.map((item) => ({
            email: item.email,
            role: item.role as SharedRole,
            expires: item.expiresAt.getTime(),
          })),
        });
        if (current.revision !== approval.expectedRevision)
          throw new RequestError(409, 'document_changed');
      }
      const finish = async () => {
        if (approval)
          await tx
            .insert(aiSharingReceipts)
            .values({
              actorId: owner.id,
              actionId: approval.receipt.id,
              documentId: name,
              fingerprint: approval.receipt.fingerprint,
              expiresAt: new Date(approval.receipt.expiresAt),
            });
      };
      if ('linkRole' in body) {
        if (body.linkRole !== null && !isSharedRole(body.linkRole))
          throw new RequestError(400, 'invalid-role');
        await tx
          .update(documents)
          .set({ linkRole: body.linkRole as SharedRole | null })
          .where(eq(documents.id, name));
        await finish();
        return;
      }
      const email =
        typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      if (
        !credentialPolicy.email.pattern.test(email) ||
        email.length > credentialPolicy.email.maxLength
      )
        throw new RequestError(400, 'invalid-email');
      if (email === owner.email)
        throw new RequestError(400, 'invalid-collaborator');
      if (body.role !== null && !isSharedRole(body.role))
        throw new RequestError(400, 'invalid-role');
      const [recipient] = await tx
        .select()
        .from(user)
        .where(eq(user.email, email));
      const [existing] = recipient
        ? await tx
            .select()
            .from(documentMembers)
            .where(
              and(
                eq(documentMembers.documentId, name),
                eq(documentMembers.userId, recipient.id),
              ),
            )
        : [];
      await tx
        .delete(invitations)
        .where(
          and(eq(invitations.documentId, name), eq(invitations.email, email)),
        );
      if (existing) {
        if (body.role)
          await tx
            .update(documentMembers)
            .set({ role: body.role as string })
            .where(
              and(
                eq(documentMembers.documentId, name),
                eq(documentMembers.userId, recipient.id),
              ),
            );
        else
          await tx
            .delete(documentMembers)
            .where(
              and(
                eq(documentMembers.documentId, name),
                eq(documentMembers.userId, recipient.id),
              ),
            );
        await finish();
        return;
      }
      if (!body.role) {
        await finish();
        return;
      }
      if (notify && !this.identity.mailConfigured)
        throw new RequestError(503, 'email-not-configured');
      secret = randomBytes(32).toString('hex');
      const id = randomUUID();
      await tx.insert(invitations).values({
        id,
        documentId: name,
        email,
        role: body.role as SharedRole,
        tokenHash: digest(secret),
        expiresAt: new Date(Date.now() + 7 * 86400_000),
      });
      if (notify) {
        const url = new URL(this.identity.baseURL);
        url.searchParams.set('doc', name);
        url.hash = new URLSearchParams({ invite: secret }).toString();
        const { to, subject, ...content } = invitationEmail({
          recipient: email,
          inviterName: owner.name,
          documentTitle: doc.title,
          role: body.role as SharedRole,
          url: url.toString(),
        });
        await tx.insert(emailOutbox).values({
          id,
          documentId: name,
          recipient: to,
          subject,
          content,
        });
        queued = true;
      }
      await finish();
    });
    if (queued) this.emailQueued();
    this.invalidate();
    return {
      ...(await this.info(name, cookie)),
      ...(secret
        ? {
            invitationToken: secret,
            invitationNotification: notify
              ? ('queued' as const)
              : ('disabled' as const),
          }
        : {}),
    };
  }
  async accept(name: string, cookie: string, secret: unknown) {
    if (typeof secret !== 'string' || !/^[a-f0-9]{64}$/.test(secret))
      throw denied();
    const actor = await requireAccount(this, cookie);
    await this.db.transaction(async (tx) => {
      const [invitation] = await tx
        .delete(invitations)
        .where(
          and(
            eq(invitations.documentId, name),
            eq(invitations.tokenHash, digest(secret)),
            eq(invitations.email, actor.email),
            gt(invitations.expiresAt, new Date()),
          ),
        )
        .returning();
      const [doc] = await tx
        .select()
        .from(documents)
        .where(and(eq(documents.id, name), isNull(documents.deletedAt)));
      if (!invitation || !doc || doc.ownerId === actor.id) throw denied();
      await tx
        .insert(documentMembers)
        .values({ documentId: name, userId: actor.id, role: invitation.role })
        .onConflictDoUpdate({
          target: [documentMembers.documentId, documentMembers.userId],
          set: { role: invitation.role },
        });
    });
    this.invalidate();
    return this.info(name, cookie);
  }
  async comments(
    name: string,
    cookie: string,
    body?: Record<string, unknown>,
    query?: CommentQuery,
  ) {
    await this.require(name, cookie, body ? 'comment' : 'read');
    if (body) {
      const text = typeof body.text === 'string' ? body.text.trim() : '';
      if (!text || text.length > 4000)
        throw new RequestError(400, 'invalid-comment');
      const actor = await this.account(cookie);
      await this.db.insert(comments).values({
        id: randomUUID(),
        documentId: name,
        author: actor?.name || 'Khách',
        authorUserId: actor?.id ?? null,
        text,
      });
    }
    const page = await commentPage(this.db, name, query || { limit: 50 });
    return query ? page : page.items;
  }
  async ownerForKey(key: string) {
    const [result] = await this.db
      .select({ id: user.id, name: user.name, email: user.email })
      .from(documents)
      .innerJoin(user, eq(user.id, documents.ownerId))
      .where(eq(documents.storageKey, key));
    return result || null;
  }
  async listUsers(activeStorageKeys: Set<string>): Promise<AdminUser[]> {
    const [users, docs, members, sessions] = await Promise.all([
      this.db.select().from(user),
      this.db.select().from(documents),
      this.db.select().from(documentMembers),
      this.db.select().from(session).where(gt(session.expiresAt, new Date())),
    ]);
    const active = docs.filter(
      (d) => !d.deletedAt && activeStorageKeys.has(d.storageKey),
    );
    return users.map((u) => ({
      ...accountOf(u),
      ownedDocuments: active.filter((d) => d.ownerId === u.id).length,
      collaboratingDocuments: active.filter((d) =>
        members.some((m) => m.documentId === d.id && m.userId === u.id),
      ).length,
      activeSessions: sessions.filter((s) => s.userId === u.id).length,
    }));
  }
  async adminDeleteUser(
    id: string,
    confirmation: unknown,
    activeKeys: Set<string>,
  ) {
    const [existing] = await this.db.select().from(user).where(eq(user.id, id));
    if (!existing) throw new DocumentAdminError('user-not-found');
    if (confirmation !== existing.email)
      throw new DocumentAdminError('delete-confirmation-required');
    const owned = await this.db
      .select()
      .from(documents)
      .where(eq(documents.ownerId, id));
    if (owned.some((d) => !d.deletedAt && activeKeys.has(d.storageKey)))
      throw new DocumentAdminError('user-has-active-documents');
    await this.db.transaction(async (tx) => {
      if (owned.length)
        await tx.delete(documents).where(
          inArray(
            documents.id,
            owned.map((d) => d.id),
          ),
        );
      await tx.delete(user).where(eq(user.id, id));
    });
  }
  async retire(key: string) {
    await this.db.transaction(async (tx) => {
      const [doc] = await tx
        .update(documents)
        .set({ deletedAt: new Date(), linkRole: null })
        .where(eq(documents.storageKey, key))
        .returning();
      if (!doc) return;
      await tx
        .update(emailOutbox)
        .set({ status: 'cancelled', content: { html: '', text: '' } })
        .where(
          and(
            eq(emailOutbox.documentId, doc.id),
            inArray(emailOutbox.status, ['pending', 'sending']),
          ),
        );
      await tx
        .delete(documentMembers)
        .where(eq(documentMembers.documentId, doc.id));
      await tx.delete(invitations).where(eq(invitations.documentId, doc.id));
      await tx.delete(comments).where(eq(comments.documentId, doc.id));
      await tx.delete(documentSearch).where(eq(documentSearch.documentId, doc.id));
    });
  }
}
