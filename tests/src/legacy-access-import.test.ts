import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { expect, it } from 'vitest';
import { FileAccessService } from '../../server/src/infrastructure/security/fileAccess';
import { connectDatabase } from '../../server/src/infrastructure/database/connection';
import { importLegacyAccess } from '../../server/src/infrastructure/database/importLegacyAccess';
import { verifyStoredPassword } from '../../server/src/infrastructure/security/passwordCompatibility';
import { createManagedAuth } from '../../server/src/infrastructure/security/managedAuth';
import { EmailOutbox } from '../../server/src/infrastructure/mail/outbox';
import { AuthenticationEmails } from '../../server/src/application/services/authenticationEmails';
import { PostgresAuthEmailAccounts } from '../../server/src/infrastructure/security/authEmailAccounts';
import { signInGuideEmail, verificationEmail } from '../../server/src/infrastructure/mail/messages';
import { documentStorageKey } from '../../server/src/infrastructure/persistence/documentStorageKey';

it.skipIf(!process.env.TEST_DATABASE_URL)(
  'imports legacy ownership without trusting email labels, preserves passwords and safely repeats',
  async () => {
    const directory = await mkdtemp(join(tmpdir(), 'syncwrite-legacy-import-'));
    const legacy = new FileAccessService(directory);
    const email = `legacy-${randomUUID()}@syncwrite.invalid`;
    const password = 'a';
    const registered = await legacy.register({ email, password, name: 'Legacy account' }, '');
    const id = legacy.create(registered.token);
    const createdAt = Date.UTC(2025, 5, 10);
    const updatedAt = createdAt + 60_000;
    await writeFile(
      join(directory, 'document-catalog.json'),
      JSON.stringify({
        documents: [
          {
            storageKey: documentStorageKey(id),
            title: 'Original document title',
            createdAt,
            updatedAt,
            deletedAt: null,
          },
        ],
      }),
    );
    const { db, pool } = connectDatabase(process.env.TEST_DATABASE_URL!);
    try {
      expect(await importLegacyAccess(db, join(directory, 'access.json'))).toEqual({
        users: 1,
        documents: 1,
        sessionsImported: 0,
        applied: false,
      });
      expect(
        (await pool.query('select id from syncwrite.users where email = $1', [email])).rowCount,
      ).toBe(0);
      await importLegacyAccess(db, join(directory, 'access.json'), true);
      const persisted = (
        await pool.query('select id,email_verified from syncwrite.users where email = $1', [email])
      ).rows[0];
      expect(persisted).toEqual({
        id: registered.account.id,
        email_verified: false,
      });
      const stored = (
        await pool.query('select password from syncwrite.accounts where user_id = $1', [
          registered.account.id,
        ])
      ).rows[0].password;
      expect(await verifyStoredPassword({ password, hash: stored })).toBe(true);
      expect(await verifyStoredPassword({ password: 'incorrect', hash: stored })).toBe(false);
      expect(
        (await pool.query('select owner_id from syncwrite.documents where id = $1', [id])).rows[0]
          .owner_id,
      ).toBe(registered.account.id);
      const importedDocument = (
        await pool.query(
          'select title, created_at, updated_at from syncwrite.documents where id = $1',
          [id],
        )
      ).rows[0];
      expect(importedDocument).toEqual({
        title: 'Original document title',
        created_at: new Date(createdAt),
        updated_at: new Date(updatedAt),
      });
      expect(
        (
          await pool.query('select id from syncwrite.sessions where user_id = $1', [
            registered.account.id,
          ])
        ).rowCount,
      ).toBe(0);
      await pool.query('update syncwrite.users set email_verified = true where id = $1', [
        registered.account.id,
      ]);
      const mail = new AuthenticationEmails(
        new EmailOutbox(db, { async send() {} }),
        new PostgresAuthEmailAccounts(db),
        {
          verification: verificationEmail,
          signInGuide: signInGuideEmail,
        },
      );
      const identity = createManagedAuth(db, mail, {
        BETTER_AUTH_URL: 'http://127.0.0.1:5173',
        BETTER_AUTH_SECRET: `synthetic-migration-${randomUUID()}-${randomUUID()}`,
      });
      const login = await identity.auth.api.signInEmail({
        body: { email, password },
        asResponse: true,
      });
      expect(login.status).toBe(200);
      await pool.query('update syncwrite.users set name = $1 where id = $2', [
        'Updated SQL profile',
        registered.account.id,
      ]);
      await importLegacyAccess(db, join(directory, 'access.json'), true);
      expect(
        (
          await pool.query('select name from syncwrite.users where id = $1', [
            registered.account.id,
          ])
        ).rows[0].name,
      ).toBe('Updated SQL profile');
      expect(
        (
          await pool.query('select id from syncwrite.workspaces where owner_id = $1', [
            registered.account.id,
          ])
        ).rowCount,
      ).toBe(1);
      expect(
        (await readdir(directory)).filter((name) => name.startsWith('access.json.pre-neon-')),
      ).toHaveLength(2);
    } finally {
      await pool.query('delete from syncwrite.documents where owner_id = $1', [
        registered.account.id,
      ]);
      await pool.query('delete from syncwrite.users where id = $1', [registered.account.id]);
      await pool.end();
      if (!resolve(directory).startsWith(resolve(tmpdir()) + sep))
        throw new Error('Unsafe test cleanup target');
      await rm(directory, { recursive: true, force: true });
    }
  },
);
