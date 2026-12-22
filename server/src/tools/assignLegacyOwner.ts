import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { eq } from 'drizzle-orm';
import { DocumentCatalog } from '../infrastructure/persistence/documentCatalog';
import { documentStorageKey } from '../infrastructure/persistence/documentStorageKey';
import { connectDatabase } from '../infrastructure/database/connection';
import { documents, user, workspaces } from '../infrastructure/database/schema';
import { loadLocalEnvironment } from '../bootstrap/environment';

loadLocalEnvironment();
async function main() {
  const [directory, docName, ownerEmail] = process.argv.slice(2);
  if (!directory || !docName || !ownerEmail || !process.env.DATABASE_DIRECT_URL)
    throw new Error(
      'DATABASE_DIRECT_URL and arguments <data-directory> <document-id> <owner-email> are required',
    );
  const catalog = new DocumentCatalog(resolve(directory));
  const { db, pool } = connectDatabase(process.env.DATABASE_DIRECT_URL);
  try {
    const entry = (await catalog.list()).find(
      (item) => item.storageKey === documentStorageKey(docName) && item.deletedAt === null,
    );
    if (!entry) throw new Error('Active legacy document not found');
    await db.transaction(async (tx) => {
      const [owner] = await tx
        .select()
        .from(user)
        .where(eq(user.email, ownerEmail.trim().toLowerCase()));
      if (!owner) throw new Error('Owner account must already exist');
      if ((await tx.select().from(documents).where(eq(documents.id, docName))).length)
        throw new Error('Ownership is already assigned');
      await tx
        .insert(workspaces)
        .values({
          id: randomUUID(),
          ownerId: owner.id,
          name: `Workspace của ${owner.name}`.slice(0, 80),
        })
        .onConflictDoNothing();
      const [workspace] = await tx
        .select()
        .from(workspaces)
        .where(eq(workspaces.ownerId, owner.id));
      await tx.insert(documents).values({
        id: docName,
        storageKey: entry.storageKey,
        workspaceId: workspace.id,
        ownerId: owner.id,
        title: entry.title,
        linkRole: null,
        legacy: true,
      });
    });
    console.log('Legacy document assigned to the SQL account with Restricted access.');
  } finally {
    await catalog.close();
    await pool.end();
  }
}
main().catch(() => {
  console.error(
    'Owner assignment failed. Verify the account, active document and existing ownership privately.',
  );
  process.exitCode = 1;
});
