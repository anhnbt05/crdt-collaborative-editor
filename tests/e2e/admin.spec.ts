import { test, expect } from '@playwright/test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import * as Y from 'yjs';
import { createServer, type ServerRuntime } from '../../server/src/bootstrap/createServer';
import { useCollaborationServer } from './helpers/collaboration';

const token = 'browser-test-admin-key-' + 'x'.repeat(32);
let runtime: ServerRuntime;
let directory: string;
test.beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'syncwrite-browser-admin-'));
  runtime = createServer({ port: 0, quiet: true, stopOnSignals: false, dataDirectory: directory, adminToken: token });
  await runtime.server.listen();
});
test.afterAll(async () => {
  await runtime?.server.destroy();
  if (directory) {
    if (!resolve(directory).startsWith(resolve(tmpdir()) + sep)) throw new Error('Invalid admin test directory');
    await rm(directory, { recursive: true, force: true });
  }
});
test.beforeEach(async ({ context }) => {
  await useCollaborationServer(context, runtime.server.webSocketURL);
  await context.route(url => url.pathname.startsWith('/api/'), async (route) => {
    const url = new URL(route.request().url());
    const response = await route.fetch({ url: runtime.server.httpURL + url.pathname + url.search });
    await route.fulfill({ response });
  });
});

test('admin header controls stay aligned on desktop and mobile in light and dark themes', async ({ page }, testInfo) => {
  await page.goto('/admin');
  await page.getByLabel('Khóa quản trị', { exact: true }).fill(token);
  await page.getByRole('button', { name: 'Mở trang quản trị', exact: true }).click();
  await expect(page.getByRole('table')).toBeVisible();
  const theme = page.getByRole('button', { name: 'Chọn chủ đề giao diện', exact: true });
  const lock = page.getByRole('button', { name: 'Khóa trang quản trị', exact: true });
  for (const width of [1280, 375, 320]) {
    await page.setViewportSize({ width, height: 812 });
    for (const name of ['Light', 'Dim']) {
      await theme.click();
      await page.getByRole('option', { name: new RegExp(`^${name}`) }).click();
      const themeBounds = await theme.boundingBox();
      const lockBounds = await lock.boundingBox();
      expect(themeBounds).not.toBeNull();
      expect(lockBounds).not.toBeNull();
      expect(Math.abs(themeBounds!.y - lockBounds!.y)).toBeLessThanOrEqual(1);
      expect(themeBounds!.height).toBe(lockBounds!.height);
      expect(themeBounds!.height).toBeGreaterThanOrEqual(width < 700 ? 44 : 36);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`admin-${width}-${name}.png`), fullPage: true });
    }
  }
  await lock.click();
  await expect(page.getByLabel('Khóa quản trị', { exact: true })).toBeVisible();
  await expect(page.getByRole('table')).toHaveCount(0);
});

test('admin pagination handles boundaries and resets to the first page after a search', async ({ page }) => {
  const documents = Array.from({ length: 26 }, (_, index) => ({
    storageKey: (index + 1).toString(16).padStart(64, '0'), docId: crypto.randomUUID(), title: `Tài liệu ${index + 1}`,
    createdAt: Date.now(), updatedAt: Date.now(), deletedAt: null, purgedAt: null, stateBytes: 0, connectedUsers: 0,
  }));
  await page.route('**/api/admin/documents?*', async (route) => {
    const query = new URL(route.request().url()).searchParams;
    const pageNumber = Number(query.get('page'));
    const matches = documents.filter((document) => document.docId.includes(query.get('q') || ''));
    await route.fulfill({ json: {
      totalCreated: 26, activeCount: 26, deletedCount: 0, totalMatches: matches.length, page: pageNumber, pageSize: 25,
      documents: matches.slice((pageNumber - 1) * 25, pageNumber * 25),
    } });
  });
  await page.goto('/admin');
  await page.getByLabel('Khóa quản trị', { exact: true }).fill(token);
  await page.getByRole('button', { name: 'Mở trang quản trị', exact: true }).click();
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

test('admin inventory requires a key, distinguishes duplicate names, confirms deletion and preserves local backups', async ({ page, context }, testInfo) => {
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
  const admin = await context.newPage();
  await admin.setViewportSize({ width: 1280, height: 800 });
  await admin.goto('/admin');
  await expect(admin).toHaveTitle('Quản trị tài liệu · SyncWrite');
  await expect(admin.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow');
  await expect(admin.getByRole('table')).toHaveCount(0);
  await admin.getByLabel('Khóa quản trị', { exact: true }).fill('wrong-key');
  await admin.getByRole('button', { name: 'Mở trang quản trị', exact: true }).click();
  await expect(admin.getByRole('alert')).toContainText('Khóa quản trị không đúng');
  await admin.getByLabel('Khóa quản trị', { exact: true }).fill(token);
  await admin.getByRole('button', { name: 'Mở trang quản trị', exact: true }).click();
  await expect(admin.getByRole('table')).toBeVisible();
  const cards = admin.locator('.admin-card strong');
  await expect(cards).toHaveText(['2', '2', '0']);
  await expect(admin.getByRole('cell', { name: first, exact: true })).toBeVisible();
  await expect(admin.getByRole('cell', { name: second, exact: true })).toBeVisible();
  expect(await admin.evaluate(() => [JSON.stringify(localStorage), JSON.stringify(sessionStorage)].join(' '))).not.toContain(token);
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
  await expect(page.getByRole('heading', { name: 'Tài liệu đã bị xóa', exact: true })).toBeVisible();
  await expect(page.locator('.tiptap-editor')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Mở bản trên máy chủ', exact: true })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Tài liệu đã bị xóa', exact: true })).toBeVisible();
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Tải bản sao lưu 1', exact: true }).click();
  const backup = JSON.parse(await readFile((await (await downloaded).path())!, 'utf8'));
  const recovered = new Y.Doc();
  Y.applyUpdate(recovered, Buffer.from(backup.update, 'base64'));
  expect(recovered.getXmlFragment('default').toString()).toContain(text);
  recovered.destroy();
  await admin.reload();
  await expect(admin.getByLabel('Khóa quản trị', { exact: true })).toBeVisible();
  await expect(admin.getByRole('table')).toHaveCount(0);
});

test('a paused offline draft is preserved and cannot recreate a document after admin deletion', async ({ page, context }) => {
  const id = crypto.randomUUID();
  await page.goto('/?doc=' + id);
  await page.locator('.tiptap-editor').fill('Nội dung ban đầu');
  await expect(page.locator('.sync-badge')).toHaveText('Đã đồng bộ');
  await page.locator('.status-btn.disconnect').click();
  const offlineText = 'Sửa offline cần được giữ riêng';
  await page.locator('.tiptap-editor').fill(offlineText);
  const admin = await context.newPage();
  await admin.goto('/admin');
  await admin.getByLabel('Khóa quản trị', { exact: true }).fill(token);
  await admin.getByRole('button', { name: 'Mở trang quản trị', exact: true }).click();
  await admin.getByRole('textbox', { name: 'Tìm tài liệu' }).fill(id);
  await admin.getByRole('button', { name: 'Tìm kiếm', exact: true }).click();
  await expect(admin.locator('tbody tr')).toHaveCount(1);
  await admin.getByRole('button', { name: 'Xóa tài liệu', exact: true }).click();
  await admin.getByRole('textbox', { name: 'Nhập lại ID bên dưới để xác nhận' }).fill(id);
  await admin.getByRole('button', { name: 'Xác nhận xóa', exact: true }).click();
  await expect(admin.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.tiptap-editor')).toHaveText(offlineText);
  await page.locator('.status-btn.reconnect').click();
  await expect(page.getByRole('heading', { name: 'Tài liệu đã bị xóa', exact: true })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Tải bản sao lưu 1', exact: true }).click();
  const backup = JSON.parse(await readFile((await (await download).path())!, 'utf8'));
  const recovered = new Y.Doc();
  Y.applyUpdate(recovered, Buffer.from(backup.update, 'base64'));
  expect(recovered.getXmlFragment('default').toString()).toContain(offlineText);
  recovered.destroy();
  expect((await page.request.get(runtime.server.httpURL + '/api/history?doc=' + id)).status()).toBe(410);
});
