import { test, expect, type Page, type Browser, type BrowserContext } from '@playwright/test';
import {
  administrator,
  administratorCookie,
  administratorAuthorizer,
} from '../fixtures/administrator';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { createServer, type ServerRuntime } from '../../server/src/bootstrap/createServer';
import { useCollaborationServer } from './helpers/collaboration';

const password = 'synthetic-admin-password-123';
async function signInAdmin(page: Page, value = password) {
  await page.getByLabel('Email hoặc username', { exact: true }).fill('admin');
  await page.getByLabel('Mật khẩu', { exact: true }).fill(value);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
}
let runtime: ServerRuntime;
let directory: string;
test.beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'syncwrite-browser-admin-'));
  runtime = createServer({
    authentication: false,
    port: 0,
    quiet: true,
    stopOnSignals: false,
    dataDirectory: directory,
    adminAuthorizer: administratorAuthorizer,
  });
  await runtime.server.listen();
});
test.afterAll(async () => {
  await runtime?.server.destroy();
  if (directory) {
    if (!resolve(directory).startsWith(resolve(tmpdir()) + sep))
      throw new Error('Invalid admin test directory');
    await rm(directory, { recursive: true, force: true });
  }
});
async function attachFixture(context: BrowserContext) {
  await useCollaborationServer(context, runtime.server.webSocketURL);
  await context.route(
    (url) => url.pathname.startsWith('/api/'),
    async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/auth/session') {
        const signedIn = (route.request().headers().cookie || '').includes(administratorCookie);
        await route.fulfill({
          json: {
            enabled: false,
            account: signedIn ? administrator : null,
            features: { managedAuth: false, google: false, email: false, workspace: false },
          },
        });
        return;
      }
      if (url.pathname === '/api/auth/sign-in/username') {
        const body = route.request().postDataJSON();
        if (body.username !== 'admin' || body.password !== password)
          await route.fulfill({ status: 401, json: { code: 'INVALID_USERNAME_OR_PASSWORD' } });
        else
          await route.fulfill({
            json: { user: administrator },
            headers: { 'Set-Cookie': administratorCookie + '; Path=/; HttpOnly; SameSite=Lax' },
          });
        return;
      }
      if (['/api/auth/logout', '/api/auth/sign-out'].includes(url.pathname)) {
        await route.fulfill({
          json: { success: true },
          headers: {
            'Set-Cookie': 'syncwrite-test-admin=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax',
          },
        });
        return;
      }
      const response = await route.fetch({
        url: runtime.server.httpURL + url.pathname + url.search,
      });
      await route.fulfill({ response });
    },
  );
}
const operatorContexts: BrowserContext[] = [];
async function operatorPage(browser: Browser) {
  const context = await browser.newContext();
  operatorContexts.push(context);
  await attachFixture(context);
  return context.newPage();
}
test.beforeEach(async ({ context }) => attachFixture(context));
test.afterEach(async () => {
  for (const context of operatorContexts.splice(0)) await context.close();
});

test('admin account menu keeps logout reachable on desktop and mobile', async ({ page }, testInfo) => {
  await page.goto('/admin');
  await signInAdmin(page);
  await expect(page.getByRole('table')).toBeVisible();
  const header = page.locator('.admin-header');
  const trigger = header.getByRole('button', { name: `Tài khoản của ${administrator.name}` });
  const panel = header.getByRole('region', { name: 'Tài khoản', exact: true });
  const logout = header.getByRole('button', { name: 'Đăng xuất', exact: true });
  await expect(header.getByRole('button')).toHaveCount(1);
  for (const width of [1280, 375, 320]) {
    await page.setViewportSize({ width, height: 812 });
    await trigger.click();
    await expect(panel.getByText(administrator.name, { exact: true })).toBeVisible();
    await expect(logout).toBeInViewport();
    expect((await logout.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({ path: testInfo.outputPath('admin-' + width + '.png'), fullPage: true });
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
  }
  await trigger.click();
  await logout.click();
  await expect(page.getByLabel('Email hoặc username', { exact: true })).toBeVisible();
  await expect(page.getByRole('table')).toHaveCount(0);
});

test('user deletion prevents repeated submissions and preserves confirmation after a failed request', async ({
  page,
}) => {
  const user = {
    id: crypto.randomUUID(),
    email: 'delete-test@syncwrite.invalid',
    name: 'Người dùng thử',
    ownedDocuments: 0,
    collaboratingDocuments: 1,
    activeSessions: 1,
  };
  let deleted = false;
  let attempts = 0;
  let release = () => {};
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/admin/users?*', (route) =>
    route.fulfill({
      json: {
        totalUsers: deleted ? 0 : 1,
        activeSessionUsers: deleted ? 0 : 1,
        totalMatches: deleted ? 0 : 1,
        page: 1,
        pageSize: 25,
        users: deleted ? [] : [user],
      },
    }),
  );
  await page.route('**/api/admin/users/' + user.id, async (route) => {
    attempts += 1;
    if (attempts === 1) {
      await pending;
      await route.fulfill({ status: 503, json: { error: 'temporarily-unavailable' } });
    } else {
      deleted = true;
      await route.fulfill({ json: { deleted: true } });
    }
  });
  try {
    await page.goto('/admin');
    await signInAdmin(page);
    await page.getByRole('button', { name: 'Người dùng', exact: true }).click();
    await page.getByRole('button', { name: 'Xóa', exact: true }).click();
    const dialog = page.getByRole('dialog');
    const confirmation = dialog.getByLabel('Nhập lại email bên dưới để xác nhận');
    await confirmation.fill(user.email);
    await dialog.getByRole('button', { name: 'Xác nhận xóa', exact: true }).click();
    await expect(dialog.getByRole('button', { name: 'Đang xóa…', exact: true })).toBeDisabled();
    await expect(dialog.getByRole('button', { name: 'Hủy', exact: true })).toBeDisabled();
    await expect(confirmation).toBeDisabled();
    await expect.poll(() => attempts).toBe(1);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    expect(attempts).toBe(1);
    release();
    await expect(dialog.getByRole('alert')).toContainText('Không thực hiện được yêu cầu');
    await expect(confirmation).toHaveValue(user.email);
    await dialog.getByRole('button', { name: 'Xác nhận xóa', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText('Không có người dùng phù hợp.', { exact: true })).toBeVisible();
    expect(attempts).toBe(2);
  } finally {
    release();
  }
});

test('admin pagination handles boundaries and resets to the first page after a search', async ({
  page,
}) => {
  const documents = Array.from({ length: 26 }, (_, index) => ({
    storageKey: (index + 1).toString(16).padStart(64, '0'),
    docId: crypto.randomUUID(),
    title: `Tài liệu ${index + 1}`,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    deletedAt: null,
    purgedAt: null,
    stateBytes: 0,
    connectedUsers: 0,
  }));
  await page.route('**/api/admin/documents?*', async (route) => {
    const query = new URL(route.request().url()).searchParams;
    const pageNumber = Number(query.get('page'));
    const matches = documents.filter((document) => document.docId.includes(query.get('q') || ''));
    await route.fulfill({
      json: {
        totalCreated: 26,
        activeCount: 26,
        deletedCount: 0,
        totalMatches: matches.length,
        page: pageNumber,
        pageSize: 25,
        documents: matches.slice((pageNumber - 1) * 25, pageNumber * 25),
      },
    });
  });
  await page.goto('/admin');
  await signInAdmin(page);
  const pagination = page.getByRole('navigation', { name: 'Phân trang tài liệu', exact: true });
  const previous = pagination.getByRole('button', { name: 'Trang trước', exact: true });
  const next = pagination.getByRole('button', { name: 'Trang sau', exact: true });
  await expect(pagination).toContainText('1–25 / 26');
  await expect(previous).toBeDisabled();
  await next.click();
  await expect(pagination).toContainText('26–26 / 26');
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await expect(next).toBeDisabled();
  await previous.click();
  await expect(page.locator('tbody tr')).toHaveCount(25);
  await next.click();
  await expect(pagination).toContainText('26–26 / 26');
  await page.getByRole('textbox', { name: 'Tìm tài liệu', exact: true }).fill(documents[0].docId);
  await page.getByRole('button', { name: 'Tìm kiếm', exact: true }).click();
  await expect(pagination).toContainText('1–1 / 1');
  await expect(previous).toBeDisabled();
  await expect(next).toBeDisabled();
});

test('admin inventory requires a signed-in account, distinguishes duplicate names, confirms deletion and preserves local backups', async ({
  page,
  browser,
}, testInfo) => {
  await page.goto('/');
  await page.getByRole('textbox', { name: 'Tên tài liệu mới' }).fill('Cùng tên quản trị');
  await page.getByRole('button', { name: 'Tạo tài liệu', exact: true }).click();
  await page.locator('.tiptap-editor').fill('Tài liệu thứ nhất');
  const first = new URL(page.url()).searchParams.get('doc')!;
  await page.getByRole('button', { name: 'Trang bắt đầu SyncWrite', exact: true }).click();
  await page.getByRole('textbox', { name: 'Tên tài liệu mới' }).fill('Cùng tên quản trị');
  await page.getByRole('button', { name: 'Tạo tài liệu', exact: true }).click();
  const text = 'Bản nháp vẫn còn khi quản trị viên xóa';
  await page.locator('.tiptap-editor').fill(text);
  const second = new URL(page.url()).searchParams.get('doc')!;
  const admin = await operatorPage(browser);
  await admin.setViewportSize({ width: 1280, height: 800 });
  await admin.goto('/admin');
  await expect(admin).toHaveTitle('Quản trị hệ thống - SyncWrite');
  await expect(admin.locator('meta[name="robots"]')).toHaveAttribute(
    'content',
    'noindex, nofollow',
  );
  await expect(admin.getByRole('table')).toHaveCount(0);
  await signInAdmin(admin, 'wrong-password');
  await expect(admin.getByRole('alert')).toContainText(
    'Tên đăng nhập hoặc mật khẩu không chính xác',
  );
  await signInAdmin(admin);
  await expect(admin.getByRole('table')).toBeVisible();
  const cards = admin.locator('.admin-card strong');
  await expect(cards).toHaveText(['2', '2', '0']);
  await expect(admin.getByRole('cell', { name: first, exact: true })).toBeVisible();
  await expect(admin.getByRole('cell', { name: second, exact: true })).toBeVisible();
  for (const name of ['Người đang mở', 'Nội dung đã lưu', 'Trạng thái', 'Thao tác']) {
    const column = admin.getByRole('columnheader', { name, exact: true });
    await expect(column).toHaveCSS('text-align', 'center');
    const index = await column.evaluate((cell) => (cell as HTMLTableCellElement).cellIndex);
    await expect(admin.locator('tbody tr').first().getByRole('cell').nth(index)).toHaveCSS(
      'text-align',
      'center',
    );
  }
  expect(
    await admin.evaluate(() =>
      [JSON.stringify(localStorage), JSON.stringify(sessionStorage)].join(' '),
    ),
  ).not.toContain(password);
  await admin.screenshot({ path: testInfo.outputPath('admin-desktop.png'), fullPage: true });
  await admin.setViewportSize({ width: 375, height: 812 });
  expect(await admin.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await admin.getByRole('textbox', { name: 'Tìm tài liệu' }).fill(second);
  await admin.getByRole('button', { name: 'Tìm kiếm', exact: true }).click();
  await expect(admin.locator('tbody tr')).toHaveCount(1);
  await admin.getByRole('button', { name: 'Xóa tài liệu', exact: true }).click();
  await expect(admin.getByRole('dialog')).toBeVisible();
  await expect(admin.getByRole('button', { name: 'Hủy', exact: true })).toBeFocused();
  await admin.keyboard.press('Escape');
  await expect(admin.getByRole('dialog')).toHaveCount(0);
  await expect(admin.getByRole('button', { name: 'Xóa tài liệu', exact: true })).toBeFocused();
  await admin.getByRole('button', { name: 'Xóa tài liệu', exact: true }).click();
  const confirm = admin.getByRole('button', { name: 'Xác nhận xóa', exact: true });
  await expect(confirm).toBeDisabled();
  await admin.getByRole('textbox', { name: 'Nhập lại ID bên dưới để xác nhận' }).fill(first);
  await expect(confirm).toBeDisabled();
  await admin.getByRole('textbox', { name: 'Nhập lại ID bên dưới để xác nhận' }).fill(second);
  await confirm.click();
  await expect(admin.getByRole('dialog')).toHaveCount(0);
  await expect(cards).toHaveText(['2', '1', '1']);
  await expect(
    page.getByRole('heading', { name: 'Tài liệu đã bị xóa', exact: true }),
  ).toBeVisible();
  await expect(page.locator('.tiptap-editor')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Mở bản trên máy chủ', exact: true })).toHaveCount(
    0,
  );
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Tài liệu đã bị xóa', exact: true }),
  ).toBeVisible();
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Tải bản sao lưu 1 (.md)', exact: true }).click();
  const file = await downloaded;
  expect(file.suggestedFilename()).toMatch(/\.md$/);
  const backup = await readFile(await file.path(), 'utf8');
  expect(backup).toContain(text);
  await admin.reload();
  await expect(admin.getByRole('table')).toBeVisible();
  await expect(admin.getByLabel('Email hoặc username', { exact: true })).toHaveCount(0);
});

test('a paused offline draft is preserved and cannot recreate a document after admin deletion', async ({
  page,
  browser,
}) => {
  const id = crypto.randomUUID();
  await page.goto('/?doc=' + id);
  await page.locator('.tiptap-editor').fill('Nội dung ban đầu');
  await expect(page.locator('.sync-badge')).toHaveText('Đã đồng bộ');
  await page.locator('.status-btn.disconnect').click();
  const offlineText = 'Sửa offline cần được giữ riêng';
  await page.locator('.tiptap-editor').fill(offlineText);
  const admin = await operatorPage(browser);
  await admin.goto('/admin');
  await signInAdmin(admin);
  await admin.getByRole('textbox', { name: 'Tìm tài liệu' }).fill(id);
  await admin.getByRole('button', { name: 'Tìm kiếm', exact: true }).click();
  await expect(admin.locator('tbody tr')).toHaveCount(1);
  await admin.getByRole('button', { name: 'Xóa tài liệu', exact: true }).click();
  await admin.getByRole('textbox', { name: 'Nhập lại ID bên dưới để xác nhận' }).fill(id);
  await admin.getByRole('button', { name: 'Xác nhận xóa', exact: true }).click();
  await expect(admin.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.tiptap-editor')).toHaveText(offlineText);
  await page.locator('.status-btn.reconnect').click();
  await expect(
    page.getByRole('heading', { name: 'Tài liệu đã bị xóa', exact: true }),
  ).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Tải bản sao lưu 1 (.md)', exact: true }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.md$/);
  const backup = await readFile(await file.path(), 'utf8');
  expect(backup).toContain(offlineText);
  expect((await page.request.get(runtime.server.httpURL + '/api/history?doc=' + id)).status()).toBe(
    410,
  );
});
