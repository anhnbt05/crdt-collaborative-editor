import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { createApplication } from '../../server/src/bootstrap/createApplication';
import { connectDatabase } from '../../server/src/infrastructure/database/connection';
import { provisionAdministrator } from '../../server/src/infrastructure/database/provisionAdministrator';
import { baseURL } from './helpers/ports';

test('administrator signs in by username without email, retains its session on reload, loses revoked rights and signs out', async ({
  page,
  context,
}) => {
  test.skip(!process.env.TEST_DATABASE_URL, 'Requires the isolated SQL test database');
  test.setTimeout(45_000);
  const username = `admin_${randomUUID().slice(0, 8)}`;
  const password = 'Test1234';
  const directory = await mkdtemp(join(tmpdir(), 'syncwrite-admin-browser-'));
  const { db, pool } = connectDatabase(process.env.TEST_DATABASE_URL!);
  const actor = await provisionAdministrator(db, { username, password });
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
      BETTER_AUTH_SECRET: `synthetic-browser-admin-${randomUUID()}-${randomUUID()}`,
    },
  );
  await runtime.server.listen();
  try {
    await page.route(
      (url) => url.pathname.startsWith('/api/'),
      async (route) => {
        const url = new URL(route.request().url());
        if (url.pathname.startsWith('/api/admin/'))
          expect(route.request().headers().authorization).toBeUndefined();
        const response = await route.fetch({
          url: runtime.server.httpURL + url.pathname + url.search,
          maxRedirects: 0,
        });
        await route.fulfill({ response });
      },
    );
    await page.goto('/admin');
    await expect(
      page.getByRole('heading', { name: 'Đăng nhập quản trị', exact: true }),
    ).toBeVisible();
    await expect(page.getByLabel('Email', { exact: true })).toHaveCount(0);
    await expect(page.getByLabel('Khóa quản trị', { exact: true })).toHaveCount(0);
    await page.getByLabel('Email hoặc username', { exact: true }).fill(username);
    await page.getByLabel('Mật khẩu', { exact: true }).fill('wrong-password');
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText(
      'Tên đăng nhập hoặc mật khẩu không chính xác',
    );
    await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await expect(page.getByRole('table')).toBeVisible();
    expect(
      (await context.cookies()).some(
        (cookie) => cookie.name.includes('session_token') && cookie.httpOnly,
      ),
    ).toBe(true);
    await page.reload();
    await expect(page.getByRole('table')).toBeVisible();
    await page.getByRole('button', { name: 'Người dùng', exact: true }).click();
    const row = page.locator(`tr[data-user-id="${actor.id}"]`);
    await expect(row).toContainText(`@${username}`);
    await expect(row).not.toContainText(actor.id);
    await expect(row.getByRole('button')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Sửa', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Đăng xuất phiên', exact: true })).toHaveCount(0);
    for (const name of ['Tài liệu sở hữu', 'Đang cộng tác', 'Phiên đăng nhập', 'Thao tác']) {
      const column = page.getByRole('columnheader', { name, exact: true });
      await expect(column).toHaveCSS('text-align', 'center');
      const index = await column.evaluate((cell) => (cell as HTMLTableCellElement).cellIndex);
      await expect(row.getByRole('cell').nth(index)).toHaveCSS('text-align', 'center');
    }
    await expect(row.getByRole('button', { name: 'Xóa', exact: true })).toBeDisabled();
    await pool.query("update syncwrite.users set system_role='user' where id=$1", [actor.id]);
    await page.getByRole('button', { name: 'Tải lại danh sách', exact: true }).click();
    await expect(
      page.getByRole('heading', { name: 'Bạn chưa có quyền quản trị', exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('table')).toHaveCount(0);
    await pool.query("update syncwrite.users set system_role='admin' where id=$1", [actor.id]);
    await page.reload();
    await expect(page.getByRole('table')).toBeVisible();
    await page.getByRole('button', { name: /^Tài khoản của / }).click();
    const account = page.getByRole('region', { name: 'Tài khoản', exact: true });
    await expect(account.getByText(username, { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
    await expect(
      page.getByRole('heading', { name: 'Đăng nhập quản trị', exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('table')).toHaveCount(0);
    await page.goto('/');
    await page.getByLabel('Email hoặc username', { exact: true }).fill(username);
    await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByRole('table')).toBeVisible();
  } finally {
    await runtime.server.destroy();
    try {
      await pool.query('delete from syncwrite.users where id=$1', [actor.id]);
    } finally {
      await pool.end();
      if (!resolve(directory).startsWith(resolve(tmpdir()) + sep))
        throw new Error('Unsafe fixture cleanup');
      await rm(directory, { recursive: true, force: true });
    }
  }
});
