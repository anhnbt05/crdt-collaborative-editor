import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { hashNewPassword } from '../security/passwordCompatibility';
import type { Database } from './connection';
import { account, session, user, workspaces } from './schema';

/** Trusted operator provisioning only. Public authentication never accepts system roles/usernames. */
export async function provisionAdministrator(
  db: Database,
  input: { username: string; password: string; resetPassword?: boolean },
) {
  const username = input.username.trim().toLowerCase();
  if (!/^[a-z0-9_.]{3,30}$/.test(username)) throw new Error('invalid-admin-username');
  if (input.password.length < 12 || input.password.length > 256)
    throw new Error('invalid-admin-password');
  const password = await hashNewPassword(input.password);
  return db.transaction(async (tx) => {
    // Lock existing credentials during reset; the unique username constraint fences creation races.
    const candidates = await tx
      .select()
      .from(user)
      .where(eq(user.username, username))
      .for('update');
    const existing = candidates[0];
    if (
      existing &&
      (existing.systemRole !== 'admin' || !existing.email.endsWith('@accounts.syncwrite.invalid'))
    )
      throw new Error('admin-identity-conflict');
    if (existing && !input.resetPassword)
      return { id: existing.id, username, created: false, passwordChanged: false };
    const id = existing?.id ?? randomUUID();
    if (!existing) {
      await tx
        .insert(user)
        .values({
          id,
          name: 'Quản trị viên',
          email: `admin-${id}@accounts.syncwrite.invalid`,
          emailVerified: true,
          username,
          systemRole: 'admin',
        });
      await tx
        .insert(workspaces)
        .values({ id: randomUUID(), ownerId: id, name: 'Workspace quản trị' });
    }
    await tx
      .insert(account)
      .values({ id: randomUUID(), accountId: id, userId: id, providerId: 'credential', password })
      .onConflictDoUpdate({
        target: [account.providerId, account.accountId],
        set: { password, updatedAt: new Date() },
      });
    if (existing) await tx.delete(session).where(eq(session.userId, id));
    return { id, username, created: !existing, passwordChanged: true };
  });
}
