import { randomUUID } from 'node:crypto';
import { readFile, copyFile, chmod } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { eq } from 'drizzle-orm';
import type { Database } from './connection';
import {
  account,
  comments,
  documentMembers,
  documents,
  invitations,
  user,
  workspaces,
} from './schema';
import { documentStorageKey } from '../persistence/documentStorageKey';
import type { SharedRole } from '../../../../shared/access';
import { isSharedRole } from '../../../../shared/access';

interface LegacyState {
  users: { id: string; email: string; name: string; password: string }[];
  documents: {
    name: string;
    owner: string;
    legacy?: boolean;
    linkRole: SharedRole | null;
    collaborators: { id: string; role: SharedRole }[];
    invitations?: {
      email: string;
      role: SharedRole;
      hash: string;
      expires: number;
    }[];
    comments: { id: string; author: string; text: string; createdAt: number }[];
  }[];
}

/** Repeatable import. It never trusts existing email labels as verified ownership. */
export async function importLegacyAccess(db: Database, path: string, apply = false) {
  const state = JSON.parse(await readFile(path, 'utf8')) as LegacyState;
  if (!Array.isArray(state.users) || !Array.isArray(state.documents))
    throw new Error('Invalid legacy access data');
  for (const u of state.users) {
    if (
      !u.id ||
      !u.name ||
      typeof u.email !== 'string' ||
      !/^scrypt-v1:[a-f0-9]{32}:[a-f0-9]{128}$/.test(u.password)
    )
      throw new Error('Invalid legacy account');
    const existing = await db.select().from(user).where(eq(user.email, u.email));
    if (existing.some((record) => record.id !== u.id))
      throw new Error('Legacy account identity conflicts with SQL data');
    const [byId] = await db.select().from(user).where(eq(user.id, u.id));
    if (byId && byId.email !== u.email) throw new Error('Legacy user ID conflicts with SQL data');
  }
  const catalog = JSON.parse(
    await readFile(join(dirname(path), 'document-catalog.json'), 'utf8').catch(
      () => '{"documents":[]}',
    ),
  );
  const entries: {
    storageKey: string;
    title: string;
    deletedAt: number | null;
    createdAt?: number | null;
    updatedAt?: number | null;
  }[] = Array.isArray(catalog) ? catalog : catalog.documents || catalog.entries || [];
  for (const doc of state.documents) {
    if (
      !doc.name ||
      !state.users.some((u) => u.id === doc.owner) ||
      (doc.linkRole !== null && !isSharedRole(doc.linkRole))
    )
      throw new Error('Invalid legacy document owner');
    const [existing] = await db.select().from(documents).where(eq(documents.id, doc.name));
    if (existing && existing.ownerId !== doc.owner)
      throw new Error('Legacy document ownership conflicts with SQL data');
  }
  const summary = {
    users: state.users.length,
    documents: state.documents.length,
    sessionsImported: 0,
    applied: apply,
  };
  if (!apply) return summary;
  const backup = `${path}.pre-neon-${Date.now()}.bak`;
  await copyFile(path, backup);
  await chmod(backup, 0o600);
  await db.transaction(async (tx) => {
    for (const u of state.users) {
      await tx
        .insert(user)
        .values({
          id: u.id,
          email: u.email,
          name: u.name,
          emailVerified: false,
        })
        .onConflictDoNothing();
      await tx
        .insert(account)
        .values({
          id: randomUUID(),
          userId: u.id,
          accountId: u.id,
          providerId: 'credential',
          password: u.password,
        })
        .onConflictDoNothing();
      await tx
        .insert(workspaces)
        .values({
          id: randomUUID(),
          ownerId: u.id,
          name: `Workspace của ${u.name}`.slice(0, 80),
        })
        .onConflictDoNothing();
    }
    for (const doc of state.documents) {
      if ((await tx.select().from(documents).where(eq(documents.id, doc.name))).length) continue;
      const [workspace] = await tx
        .select()
        .from(workspaces)
        .where(eq(workspaces.ownerId, doc.owner));
      const entry = entries.find((e) => e.storageKey === documentStorageKey(doc.name));
      await tx.insert(documents).values({
        id: doc.name,
        storageKey: documentStorageKey(doc.name),
        ownerId: doc.owner,
        workspaceId: workspace.id,
        title: entry?.title || 'Tài liệu chưa đặt tên',
        ...(entry?.createdAt != null ? { createdAt: new Date(entry.createdAt) } : {}),
        ...(entry?.updatedAt != null ? { updatedAt: new Date(entry.updatedAt) } : {}),
        legacy: !!doc.legacy,
        linkRole: entry?.deletedAt ? null : doc.linkRole,
        deletedAt: entry?.deletedAt ? new Date(entry.deletedAt) : null,
      });
      if (entry?.deletedAt) continue;
      for (const member of doc.collaborators) {
        if (!isSharedRole(member.role) || !state.users.some((u) => u.id === member.id))
          throw new Error('Invalid legacy collaborator');
        await tx.insert(documentMembers).values({
          documentId: doc.name,
          userId: member.id,
          role: member.role,
        });
      }
      for (const invite of doc.invitations || [])
        if (invite.expires > Date.now()) {
          if (!isSharedRole(invite.role) || !/^[a-f0-9]{64}$/.test(invite.hash))
            throw new Error('Invalid legacy invitation');
          await tx.insert(invitations).values({
            id: randomUUID(),
            documentId: doc.name,
            email: invite.email,
            role: invite.role,
            tokenHash: invite.hash,
            expiresAt: new Date(invite.expires),
          });
        }
      for (const comment of doc.comments)
        await tx.insert(comments).values({
          id: comment.id,
          documentId: doc.name,
          author: comment.author,
          text: comment.text,
          createdAt: new Date(comment.createdAt),
        });
    }
  });
  return summary;
}
