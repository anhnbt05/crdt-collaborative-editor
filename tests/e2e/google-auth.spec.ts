import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { createApplication } from '../../server/src/bootstrap/createApplication';
import { connectDatabase } from '../../server/src/infrastructure/database/connection';
import { hashNewPassword } from '../../server/src/infrastructure/security/passwordCompatibility';
import { documentStorageKey } from '../../server/src/infrastructure/persistence/documentStorageKey';
import { baseURL } from './helpers/ports';

test('Google button completes the native callback and reuses the existing password account and workspace', async ({
  page,
}) => {
  test.skip(!process.env.TEST_DATABASE_URL, 'Requires the isolated SQL test database');
  test.setTimeout(45_000);
  const userId = randomUUID(),
    workspaceId = randomUUID(),
    documentId = randomUUID();
  const email = `google-browser-${userId}@syncwrite.invalid`;
  const password = 'Synthetic-password-123';
  const directory = await mkdtemp(join(tmpdir(), 'syncwrite-google-browser-'));
  const runtime = await createApplication(
    {
      port: 0,
      quiet: true,
      stopOnSignals: false,
      dataDirectory: directory,
      security: { allowedOrigins: [baseURL] },
    },
    {
      DATABASE_URL: process.env.TEST_DATABASE_URL,
      BETTER_AUTH_URL: baseURL,
      BETTER_AUTH_SECRET: `synthetic-browser-secret-${randomUUID()}-${randomUUID()}`,
      GOOGLE_CLIENT_ID: 'synthetic-google-client',
      GOOGLE_CLIENT_SECRET: 'synthetic-google-secret',
    },
  );
  const { pool } = connectDatabase(process.env.TEST_DATABASE_URL!);
  try {
    await pool.query(
      'insert into syncwrite.users(id,name,email,email_verified) values($1,$2,$3,true)',
      [userId, 'Original writer', email],
    );
    await pool.query(
      'insert into syncwrite.accounts(id,account_id,provider_id,user_id,password) values($1,$2,$3,$2,$4)',
      [randomUUID(), userId, 'credential', await hashNewPassword(password)],
    );
    await pool.query('insert into syncwrite.workspaces(id,owner_id,name) values($1,$2,$3)', [
      workspaceId,
      userId,
      'My original workspace',
    ]);
    await pool.query(
      'insert into syncwrite.documents(id,storage_key,owner_id,workspace_id,title) values($1,$2,$3,$4,$5)',
      [documentId, documentStorageKey(documentId), userId, workspaceId, 'My original document'],
    );
    const context = await runtime.access.identity.auth.$context;
    const provider = context.socialProviders.find((candidate) => candidate.id === 'google')!;
    let exchanges = 0;
    // Mock the provider network seam only; state, cookies, linking, SQL and the UI remain real.
    provider.validateAuthorizationCode = async () => {
      exchanges += 1;
      return {
        accessToken: 'synthetic-google-access',
        idToken: 'synthetic-google-id',
        scopes: ['openid', 'email', 'profile'],
      };
    };
    provider.getUserInfo = async () => ({
      user: { email: email.toUpperCase(), emailVerified: true, name: 'Google display name' },
      data: { sub: `google-${userId}` },
    });
    await runtime.server.listen();
    const invalidCallback = await page.request.get(
      `${runtime.server.httpURL}/api/auth/callback/google?state=synthetic-invalid-state&code=synthetic-code`,
      {
        maxRedirects: 0,
        headers: {
          'sec-fetch-site': 'cross-site',
          'sec-fetch-mode': 'navigate',
          'sec-fetch-dest': 'document',
        },
      },
    );
    expect(invalidCallback.status()).toBe(302);
    expect(new URL(invalidCallback.headers().location).searchParams.get('error')).toBeTruthy();
    expect(invalidCallback.headers()['set-cookie'] || '').not.toContain('session_token=');
    expect(exchanges).toBe(0);
    await page.route(
      (url) => url.pathname.startsWith('/api/'),
      async (route) => {
        const url = new URL(route.request().url());
        const callback = url.pathname === '/api/auth/callback/google';
        if (callback) expect(route.request().isNavigationRequest()).toBe(true);
        const response = await route.fetch({
          url: runtime.server.httpURL + url.pathname + url.search,
          maxRedirects: 0,
          // APIRequestContext replay does not synthesize browser navigation metadata.
          headers: {
            ...(await route.request().allHeaders()),
            ...(callback
              ? {
                  'sec-fetch-site': 'cross-site',
                  'sec-fetch-mode': 'navigate',
                  'sec-fetch-dest': 'document',
                }
              : {}),
          },
        });
        await route.fulfill({ response });
      },
    );
    await page.route('https://accounts.google.com/**', async (route) => {
      const state = new URL(route.request().url()).searchParams.get('state');
      expect(state).toBeTruthy();
      const callback = `${baseURL}/api/auth/callback/google?state=${encodeURIComponent(state!)}&code=synthetic-google-code`;
      await route.fulfill({
        contentType: 'text/html',
        body: `<script>location.href=${JSON.stringify(callback)}</script>`,
      });
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Tiếp tục với Google', exact: true }).click();
    await expect(
      page.getByRole('heading', { name: 'Tài liệu của tôi', exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Mở My original document', exact: true }),
    ).toBeVisible();
    expect(new URL(page.url()).searchParams.has('error')).toBe(false);
    const account = await page.evaluate(
      async () => (await (await fetch('/api/auth/session')).json()).account,
    );
    expect(account.id).toBe(userId);
    expect(account.name).toBe('Original writer');
    expect(
      (await pool.query('select id from syncwrite.workspaces where owner_id=$1', [userId])).rows,
    ).toEqual([{ id: workspaceId }]);
    const binding = (
      await pool.query(
        "select access_token,id_token from syncwrite.accounts where provider_id='google' and user_id=$1",
        [userId],
      )
    ).rows[0];
    expect(binding.access_token).toBeTruthy();
    expect(binding.access_token).not.toBe('synthetic-google-access');
    expect(binding.id_token).toBeNull();
    expect(exchanges).toBe(1);
  } finally {
    await runtime.server.destroy();
    try {
      await pool.query('delete from syncwrite.documents where owner_id=$1', [userId]);
      await pool.query('delete from syncwrite.users where id=$1', [userId]);
    } finally {
      await pool.end();
      if (!resolve(directory).startsWith(resolve(tmpdir()) + sep))
        throw new Error('Unsafe fixture cleanup');
      await rm(directory, { recursive: true, force: true });
    }
  }
});
