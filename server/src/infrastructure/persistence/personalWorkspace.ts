import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Account } from '../../../../shared/access';
import type { Database } from '../database/connection';
import { workspaces } from '../database/schema';

/** A unique owner constraint makes concurrent first visits converge on one workspace. */
export async function ensurePersonalWorkspace(db: Database, owner: Account) {
  const [existing] = await db.select().from(workspaces).where(eq(workspaces.ownerId, owner.id));
  if (existing) return existing;
  await db
    .insert(workspaces)
    .values({
      id: randomUUID(),
      ownerId: owner.id,
      name: `Workspace của ${owner.name}`.slice(0, 80),
    })
    .onConflictDoNothing({ target: workspaces.ownerId });
  const [workspace] = await db.select().from(workspaces).where(eq(workspaces.ownerId, owner.id));
  return workspace;
}
