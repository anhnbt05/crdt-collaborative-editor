import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import {
  BACKGROUNDS,
  type Background,
  type PersonalWorkspace,
  type WorkspaceOverview,
  type WorkspaceDocumentQuery,
} from '../../../../shared/workspace';
import { isThemeId } from '../../../../shared/themes';
import type { WorkspaceAccess, WorkspaceService } from '../../application/ports/workspace';
import { RequestError } from '../../domain/requestError';
import type { Database } from '../database/connection';
import { requireWorkspaceAccount } from '../../application/services/requireAccount';
import { ensurePersonalWorkspace } from './personalWorkspace';
import { documentStorageKey } from './documentStorageKey';
import { workspaceDocuments } from './workspaceDocuments';
import {
  documentMembers,
  documents,
  invitations,
  notifications,
  user,
  workspaces,
} from '../database/schema';

const workspaceOf = (value: typeof workspaces.$inferSelect): PersonalWorkspace => ({
  id: value.id,
  name: value.name,
  theme: value.theme,
  background: value.background as Background,
  backgroundImage: value.backgroundImage,
  revision: value.revision,
});

/** One personal workspace per verified account. Sharing remains document-specific. */
export class PostgresWorkspaceService implements WorkspaceService {
  constructor(
    private readonly db: Database,
    private readonly access: WorkspaceAccess,
  ) {}
  private async currentWorkspace(cookie: string) {
    const owner = await requireWorkspaceAccount(this.access, cookie);
    const workspace = await ensurePersonalWorkspace(this.db, owner);
    return { owner, workspace };
  }
  async preferences(cookie: string) {
    return workspaceOf((await this.currentWorkspace(cookie)).workspace);
  }
  async workspaceId(cookie: string) {
    return (await this.currentWorkspace(cookie)).workspace.id;
  }
  async documents(cookie: string, query: WorkspaceDocumentQuery) {
    const owner = await requireWorkspaceAccount(this.access, cookie);
    return workspaceDocuments(this.db, owner.id, query);
  }
  async overview(cookie: string, includeDocuments = true): Promise<WorkspaceOverview> {
    const { owner, workspace } = await this.currentWorkspace(cookie);
    const db = this.db;
    const result = includeDocuments
      ? await workspaceDocuments(db, owner.id, {
          section: 'all',
          search: '',
          sort: 'recent',
          limit: 20,
        })
      : { items: [], nextCursor: null };
    const pending = await db
      .select({ invitation: invitations, title: documents.title, sender: user.name })
      .from(invitations)
      .innerJoin(documents, eq(documents.id, invitations.documentId))
      .innerJoin(user, eq(user.id, documents.ownerId))
      .where(
        and(
          eq(invitations.email, owner.email),
          gt(invitations.expiresAt, new Date()),
          isNull(documents.deletedAt),
        ),
      )
      .orderBy(desc(invitations.createdAt));
    const alerts = await db
      .select()
      .from(notifications)
      .where(eq(notifications.email, owner.email))
      .orderBy(desc(notifications.createdAt))
      .limit(100);
    return {
      workspace: workspaceOf(workspace),
      documents: result.items,
      invitations: pending.map(({ invitation, title, sender }) => ({
        id: invitation.id,
        documentId: invitation.documentId,
        role: invitation.role as 'editor' | 'commenter' | 'viewer',
        title,
        sender,
        expires: invitation.expiresAt.getTime(),
      })),
      notifications: alerts.map((n) => ({
        id: n.id,
        documentId: n.documentId,
        title: n.title,
        read: n.read,
        createdAt: n.createdAt.getTime(),
      })),
    };
  }
  async update(cookie: string, body: Record<string, unknown>) {
    const { workspace } = await this.currentWorkspace(cookie);
    if (
      typeof body.name !== 'string' ||
      !body.name.trim() ||
      body.name.trim().length > 80 ||
      !isThemeId(body.theme) ||
      !BACKGROUNDS.includes(body.background as Background) ||
      !Number.isSafeInteger(body.revision)
    )
      throw new RequestError(400, 'invalid-workspace');
    const image = body.backgroundImage;
    if (
      image !== null &&
      (typeof image !== 'string' ||
        !new RegExp(
          `^/api/workspace/background/${documentStorageKey(workspace.id)}/[a-f0-9]{64}\\.(png|jpg|webp|gif)$`,
        ).test(image))
    )
      throw new RequestError(400, 'invalid-workspace');
    const [updated] = await this.db
      .update(workspaces)
      .set({
        name: body.name.trim(),
        theme: body.theme,
        background: body.background as string,
        backgroundImage: image as string | null,
        revision: sql`${workspaces.revision} + 1`,
        updatedAt: new Date(),
      })
      .where(and(eq(workspaces.id, workspace.id), eq(workspaces.revision, body.revision as number)))
      .returning();
    if (!updated) throw new RequestError(409, 'workspace-changed');
    return workspaceOf(updated);
  }
  async acceptInvitation(cookie: string, id: string, accept: boolean) {
    const actor = await requireWorkspaceAccount(this.access, cookie);
    await this.db.transaction(async (tx) => {
      const [invitation] = await tx
        .delete(invitations)
        .where(
          and(
            eq(invitations.id, id),
            eq(invitations.email, actor.email),
            gt(invitations.expiresAt, new Date()),
          ),
        )
        .returning();
      if (!invitation) throw new RequestError(403, 'access-denied');
      const [doc] = await tx
        .select()
        .from(documents)
        .where(and(eq(documents.id, invitation.documentId), isNull(documents.deletedAt)))
        .for('update');
      if (!doc || doc.ownerId === actor.id) throw new RequestError(403, 'access-denied');
      if (accept)
        await tx
          .insert(documentMembers)
          .values({ documentId: doc.id, userId: actor.id, role: invitation.role })
          .onConflictDoUpdate({
            target: [documentMembers.documentId, documentMembers.userId],
            set: { role: invitation.role },
          });
    });
    this.access.invalidate();
  }
  async readNotifications(cookie: string) {
    const actor = await requireWorkspaceAccount(this.access, cookie);
    await this.db
      .update(notifications)
      .set({ read: true })
      .where(eq(notifications.email, actor.email));
  }
  async deleted(documentId: string) {
    await this.access.retire(documentStorageKey(documentId));
  }
  async syncDocument(documentId: string, title: string) {
    await this.db
      .update(documents)
      .set({ title: title.trim().slice(0, 300) || 'Tài liệu chưa đặt tên', updatedAt: new Date() })
      .where(and(eq(documents.id, documentId), isNull(documents.deletedAt)));
  }
}
