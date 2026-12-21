import { afterAll, beforeAll, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { createApplication } from '../../server/src/bootstrap/createApplication';
import { connectDatabase } from '../../server/src/infrastructure/database/connection';
import { provisionAdministrator } from '../../server/src/infrastructure/database/provisionAdministrator';
import { hashNewPassword } from '../../server/src/infrastructure/security/passwordCompatibility';

const enabled = !!process.env.TEST_DATABASE_URL;
const run = randomUUID();
const username = `admin_${run.slice(0, 8)}`;
const password = 'Synthetic-admin-password-123';
const origin = 'http://127.0.0.1:5173';
let runtime: Awaited<ReturnType<typeof createApplication>>;
let database: ReturnType<typeof connectDatabase>;
let directory: string;
let administratorId: string;
const normalId = randomUUID();
const normalEmail = `normal-${run}@syncwrite.invalid`;
const signupEmail = `signup-${run}@syncwrite.invalid`;
const emails = [normalEmail, signupEmail];
const cookies = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((value) => value.split(';')[0])
    .join('; ');
async function request(path: string, cookie = '', body?: object, method = body ? 'POST' : 'GET') {
  return fetch(runtime.server.httpURL + path, {
    method,
    redirect: 'manual',
    headers: {
      Origin: origin,
      Cookie: cookie,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}
async function login(value = password, direct = false) {
  const response = direct
    ? await runtime.access.identity.auth.api.signInUsername({
        body: { username, password: value },
        asResponse: true,
      })
    : await request('/api/auth/sign-in/username', '', { username, password: value });
  expect(response.status).toBe(200);
  return cookies(response);
}
beforeAll(async () => {
  if (!enabled) return;
  directory = await mkdtemp(join(tmpdir(), 'syncwrite-administrator-'));
  database = connectDatabase(process.env.TEST_DATABASE_URL!);
  const admin = await provisionAdministrator(database.db, { username, password });
  administratorId = admin.id;
  const stored = (
    await database.pool.query('select email from syncwrite.users where id=$1', [admin.id])
  ).rows[0];
  emails.push(stored.email);
  await database.pool.query(
    'insert into syncwrite.users(id,email,name,email_verified) values($1,$2,$3,true)',
    [normalId, normalEmail, 'Normal writer'],
  );
  await database.pool.query(
    "insert into syncwrite.accounts(id,account_id,user_id,provider_id,password) values($1,$2,$2,'credential',$3)",
    [randomUUID(), normalId, await hashNewPassword(password)],
  );
  runtime = await createApplication(
    {
      port: 0,
      quiet: true,
      stopOnSignals: false,
      dataDirectory: directory,
      security: { allowedOrigins: [origin] },
    },
    {
      DATABASE_URL: process.env.TEST_DATABASE_URL,
      BETTER_AUTH_URL: origin,
      BETTER_AUTH_SECRET: `synthetic-admin-tests-${randomUUID()}-${randomUUID()}`,
    },
  );
  await runtime.server.listen();
}, 30000);
afterAll(async () => {
  if (!enabled) return;
  await runtime?.server.destroy();
  if (database) {
    try {
      await database.pool.query(
        'delete from syncwrite.email_outbox where recipient=any($1::text[])',
        [emails],
      );
      await database.pool.query(
        'delete from syncwrite.documents where owner_id in (select id from syncwrite.users where email=any($1::text[]))',
        [emails],
      );
      await database.pool.query('delete from syncwrite.users where email=any($1::text[])', [
        emails,
      ]);
    } finally {
      await database.pool.end();
    }
  }
  if (directory) {
    if (!resolve(directory).startsWith(resolve(tmpdir()) + sep))
      throw new Error('Unsafe fixture cleanup');
    await rm(directory, { recursive: true, force: true });
  }
});

it.skipIf(!enabled)(
  'rejects removed user-editing and session-revocation actions without changing the user or session',
  async () => {
    const cookie = await login(password, true);
    const patch = await request(
      '/api/admin/users/' + administratorId,
      cookie,
      { name: 'Must not be saved', newPassword: 'Must-not-be-saved-123' },
      'PATCH',
    );
    expect(patch.status).toBe(405);
    expect(patch.headers.get('allow')).toBe('DELETE');
    const revoke = await request(
      '/api/admin/users/' + administratorId + '/revoke-sessions',
      cookie,
      {},
    );
    expect(revoke.status).toBe(404);
    const session = await (await request('/api/auth/session', cookie)).json();
    expect(session.account).toMatchObject({ id: administratorId, name: 'Quản trị viên' });
    expect((await request('/api/admin/users', cookie)).status).toBe(200);
    const unchangedPassword = await login(password, true);
    await request('/api/auth/sign-out', unchangedPassword, {});
    await request('/api/auth/sign-out', cookie, {});
  },
);

it.skipIf(!enabled)(
  'authenticates a provisioned administrator by username without mail and rejects bearer keys, anonymous and ordinary users',
  async () => {
    expect((await request('/api/admin/documents')).status).toBe(401);
    expect(
      (
        await fetch(runtime.server.httpURL + '/api/admin/documents', {
          headers: { Authorization: 'Bearer obsolete-operator-key' },
        })
      ).status,
    ).toBe(401);
    expect(
      (await request('/api/auth/sign-in/username', '', { username, password: 'wrong-password' }))
        .status,
    ).toBe(401);
    const normalLogin = await request('/api/auth/sign-in/email', '', {
      email: normalEmail,
      password,
    });
    expect(normalLogin.status).toBe(200);
    expect((await request('/api/admin/users', cookies(normalLogin))).status).toBe(403);
    const cookie = await login();
    const session = await (await request('/api/auth/session', cookie)).json();
    expect(session.account).toMatchObject({ id: administratorId, username, systemRole: 'admin' });
    expect(session.features.email).toBe(false);
    expect(session).not.toHaveProperty('workspace');
    expect((await request('/api/workspace', cookie)).status).toBe(403);
    expect((await request('/api/workspace/documents', cookie)).status).toBe(403);
    expect(
      (await request('/api/documents', cookie, { title: 'Admin workspace guard' })).status,
    ).toBe(403);
    expect(
      (
        await database.pool.query('select id from syncwrite.workspaces where owner_id=$1', [
          administratorId,
        ])
      ).rowCount,
    ).toBe(0);
    expect((await request('/api/admin/documents', cookie)).status).toBe(200);
    expect((await request('/api/admin/users', cookie)).status).toBe(200);
    expect(
      (
        await request(
          `/api/admin/users/${administratorId}`,
          cookie,
          { confirmation: emails[2] },
          'DELETE',
        )
      ).status,
    ).toBe(409);
  },
);

it.skipIf(!enabled)(
  'checks current role/session on every privileged request and rejects privilege or username injection',
  async () => {
    const cookie = await login();
    expect((await request('/api/admin/documents', cookie)).status).toBe(200);
    await database.pool.query("update syncwrite.users set system_role='user' where id=$1", [
      administratorId,
    ]);
    expect((await request('/api/admin/documents', cookie)).status).toBe(403);
    await database.pool.query("update syncwrite.users set system_role='admin' where id=$1", [
      administratorId,
    ]);
    expect((await request('/api/admin/documents', cookie)).status).toBe(200);
    await request('/api/auth/sign-out', cookie, {});
    expect((await request('/api/admin/documents', cookie)).status).toBe(401);
    const normalLogin = await request('/api/auth/sign-in/email', '', {
      email: normalEmail,
      password,
    });
    const normalCookie = cookies(normalLogin);
    await request('/api/auth/update-user', normalCookie, {
      name: 'Still normal',
      systemRole: 'admin',
    });
    expect(
      (await database.pool.query('select system_role from syncwrite.users where id=$1', [normalId]))
        .rows[0].system_role,
    ).toBe('user');
    expect((await request('/api/admin/users', normalCookie)).status).toBe(403);
    expect(
      (await request('/api/auth/update-user', normalCookie, { username: 'public_admin' })).status,
    ).toBe(400);
    const context = await runtime.access.identity.auth.$context;
    context.options.emailVerification!.sendVerificationEmail = async () => {};
    const maliciousBody = {
      name: 'Public signup',
      email: signupEmail,
      password,
      systemRole: 'admin',
    };
    const signup = await runtime.access.identity.auth.api.signUpEmail({
      body: maliciousBody,
      asResponse: true,
    });
    expect(signup.status).toBe(200);
    expect(
      (
        await database.pool.query(
          'select system_role,email_verified from syncwrite.users where email=$1',
          [signupEmail],
        )
      ).rows[0],
    ).toEqual({ system_role: 'user', email_verified: false });
  },
);

it.skipIf(!enabled)(
  'rejects invalid username and password bounds before provisioning',
  async () => {
    for (const value of ['ab', 'a'.repeat(31), 'with space', 'with@sign', 'tên']) {
      await expect(
        provisionAdministrator(database.db, { username: value, password }),
      ).rejects.toThrow('invalid-admin-username');
    }
    for (const value of ['', '1234567', 'a'.repeat(257)]) {
      await expect(
        provisionAdministrator(database.db, { username, password: value }),
      ).rejects.toThrow('invalid-admin-password');
    }
  },
);

it.skipIf(!enabled)(
  'preserves the password on repeated provisioning and explicitly resets credentials while revoking sessions',
  async () => {
    const cookie = await login(password, true);
    const repeat = await provisionAdministrator(database.db, {
      username,
      password: 'Other-synthetic-password-123',
    });
    expect(repeat).toMatchObject({ id: administratorId, created: false, passwordChanged: false });
    await login(password, true);
    const reset = await provisionAdministrator(database.db, {
      username,
      password: 'Reset-synthetic-password-123',
      resetPassword: true,
    });
    expect(reset.passwordChanged).toBe(true);
    expect((await request('/api/admin/users', cookie)).status).toBe(401);
    expect(
      (
        await runtime.access.identity.auth.api.signInUsername({
          body: { username, password },
          asResponse: true,
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await runtime.access.identity.auth.api.signInUsername({
          body: { username, password: 'Reset-synthetic-password-123' },
          asResponse: true,
        })
      ).status,
    ).toBe(200);
  },
);
