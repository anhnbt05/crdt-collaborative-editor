import { yjsHistoryDocuments } from '../../server/src/infrastructure/collaboration/yjsHistoryDocuments';
import { useCollaborationServer } from './helpers/collaboration';
import { selectHistoryVersion } from './helpers/history';
import { test, expect, type Page } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as Y from 'yjs';
import { createServer, type ServerRuntime } from '../../server/src/bootstrap/createServer';
import { FileHistoryStore } from '../../server/src/infrastructure/persistence/fileHistoryStore';
import { FileDocumentPersistence } from '../../server/src/infrastructure/persistence/fileDocumentPersistence';
import { VersionHistoryService } from '../../server/src/application/services/versionHistory';
import type { HistoryEntry } from '../../client/src/features/history/model/historyModel';
import { seedRichDocument } from '../src/crdt-structure';

let runtime: ServerRuntime;
let directory: string;
let seedService: VersionHistoryService<Y.Doc>;
test.beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'crdt-browser-metadata-'));
  seedService = new VersionHistoryService(new FileDocumentPersistence(directory), new FileHistoryStore(join(directory, 'history')), { documents: yjsHistoryDocuments, newToken: () => crypto.randomUUID() });
  runtime = createServer({ port: 0, dataDirectory: directory, quiet: true, stopOnSignals: false });
  runtime.server.configure({ debounce: 20, maxDebounce: 50, unloadImmediately: false });
  await runtime.server.listen();
});
test.afterAll(async () => {
  await runtime?.server.destroy();
  if (directory) await rm(directory, { recursive: true, force: true });
});
test.beforeEach(async ({ context }) => {
  await useCollaborationServer(context, runtime.server.webSocketURL);
  await context.route(url => /^\/api\/history(?:\/|$)/.test(url.pathname), async (route) => {
    const target = new URL(route.request().url());
    const response = await route.fetch({ url: `${runtime.server.httpURL}${target.pathname}${target.search}` });
    await route.fulfill({ response });
  });
});

async function versions(name: string) {
  return await (await fetch(`${runtime.server.httpURL}/api/history?${new URLSearchParams({ doc: name })}`)).json() as HistoryEntry[];
}
async function open(page: Page, name: string, user = 'Alice') {
  await page.goto(`/?doc=${name}&user=${user}`);
  await expect(page.locator('.sync-badge')).toContainText('Đã đồng bộ');
}
async function historyPanel(page: Page) {
  const more = page.getByRole('button', { name: 'Công cụ khác', exact: true });
  if (await more.isVisible()) await more.click();
  await page.getByRole('button', { name: 'Lịch sử phiên bản', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'Lịch sử phiên bản', exact: true });
  const name = new URL(page.url()).searchParams.get('doc')!;
  const original = (await versions(name)).at(-1)!;
  await selectHistoryVersion(panel, original.id);
  await expect(panel.frameLocator('iframe').locator('body')).toHaveText('Original');
  return panel;
}
async function seed(page: Page, name: string) {
  const document = new Y.Doc();
  try {
    seedRichDocument(document, [{ text: 'Original' }]);
    await seedService.save(name, document);
  } finally { document.destroy(); }
  await open(page, name);
  await expect(page.locator('.tiptap-editor')).toHaveText('Original');
  await page.locator('.tiptap-editor').fill('Live');
  await expect.poll(async () => {
    const [latest] = await versions(name);
    const response = await fetch(`${runtime.server.httpURL}/api/history/preview?${new URLSearchParams({ doc: name, id: latest.id })}`);
    return (await response.json()).html as string;
  }).toContain('Live');
}

test('names and pins a snapshot by keyboard at 320px, shares metadata and keeps preview/comparison readonly', async ({ page, context }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  const name = `metadata-mobile-${Date.now()}`;
  await seed(page, name);
  const bob = await context.newPage();
  await open(bob, name, 'Bob');
  const bobPanel = await historyPanel(bob);
  const panel = await historyPanel(page);
  const snapshots = await versions(name);
  const original = snapshots.at(-1)!;
  const previewUrl = `${runtime.server.httpURL}/api/history/preview?${new URLSearchParams({ doc: name, id: original.id })}`;
  const before = await (await fetch(previewUrl)).json();
  const stores = runtime.metrics.documentsStored;
  await panel.getByRole('button', { name: 'Đặt tên và ghim', exact: true }).focus();
  await page.keyboard.press('Enter');
  const modal = page.getByRole('dialog', { name: 'Thông tin phiên bản', exact: true });
  const markupName = 'Bản gửi khách <b>👩🏽‍💻</b>';
  const label = markupName + 'W'.repeat(80 - [...markupName].length);
  await modal.getByLabel('Tên phiên bản', { exact: true }).fill(`${label}X`);
  await expect(modal.getByRole('button', { name: 'Lưu tên phiên bản' })).toBeDisabled();
  await modal.getByLabel('Tên phiên bản', { exact: true }).fill(label);
  await page.keyboard.press('Enter');
  await expect(modal.getByRole('status')).toContainText('Đã lưu tên');
  await modal.getByRole('button', { name: 'Ghim phiên bản', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(modal.getByRole('button', { name: 'Bỏ ghim phiên bản', exact: true })).toBeVisible();
  await expect(bobPanel.locator('.history-version').filter({ hasText: label })).toContainText('Đã ghim');
  expect(await modal.locator('input').inputValue()).toBe(label);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(panel.getByRole('button', { name: 'Đặt tên và ghim', exact: true })).toBeFocused();
  await panel.getByLabel('Chỉ hiện bản ghim').check();
  await expect(panel.locator('.history-version')).toHaveCount(1);
  await expect(panel.locator('.history-version')).toContainText(label);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await panel.getByRole('button', { name: 'Xem toàn trang', exact: true }).click();
  await expect(page.locator('.history-modal-title')).toContainText(label);
  await page.keyboard.press('Escape');
  await panel.getByRole('button', { name: 'So sánh phiên bản', exact: true }).click();
  const comparison = page.locator('.history-comparison');
  await expect(comparison.getByLabel('Từ', { exact: true }).locator('option:checked')).toContainText(label);
  await expect(comparison.getByText(/Có thay đổi mới/)).toHaveCount(0);
  await page.keyboard.press('Escape');
  expect(await (await fetch(previewUrl)).json()).toEqual(before);
  expect(await versions(name)).toHaveLength(snapshots.length);
  expect(runtime.metrics.documentsStored).toBe(stores);
  await page.screenshot({ path: test.info().outputPath('history-metadata-mobile.png') });
});

test('keeps a draft through conflicts and offline errors, explicitly reloads and ignores a closed dialog response', async ({ page, context }) => {
  test.setTimeout(45000);
  const name = `metadata-conflict-${Date.now()}`;
  await seed(page, name);
  const bob = await context.newPage();
  await open(bob, name, 'Bob');
  const panel = await historyPanel(page);
  const bobPanel = await historyPanel(bob);
  await panel.getByRole('button', { name: 'Đặt tên và ghim' }).click();
  const modal = page.getByRole('dialog', { name: 'Thông tin phiên bản', exact: true });
  expect(await modal.evaluate((element) => element.getBoundingClientRect().width)).toBeLessThanOrEqual(480);
  await modal.getByLabel('Tên phiên bản', { exact: true }).fill('Alice draft');
  await bobPanel.getByRole('button', { name: 'Đặt tên và ghim' }).click();
  const bobModal = bob.getByRole('dialog', { name: 'Thông tin phiên bản', exact: true });
  await bobModal.getByLabel('Tên phiên bản', { exact: true }).fill('Bob accepted');
  await bobModal.getByRole('button', { name: 'Lưu tên phiên bản' }).click();
  await expect(bobModal.getByRole('status')).toContainText('Đã lưu tên');
  await expect(panel.locator('.history-version').filter({ hasText: 'Bob accepted' })).toHaveCount(1);
  await modal.getByRole('button', { name: 'Lưu tên phiên bản' }).click();
  await expect(modal.getByRole('alert')).toContainText('người khác thay đổi');
  await expect(modal.getByLabel('Tên phiên bản', { exact: true })).toHaveValue('Alice draft');
  await modal.getByRole('button', { name: 'Tải lại metadata' }).click();
  await expect(modal.getByRole('status')).toContainText('Đã tải lại');
  await expect(modal.getByLabel('Tên phiên bản', { exact: true })).toHaveValue('Alice draft');
  await modal.getByRole('button', { name: 'Lưu tên phiên bản' }).click();
  await expect(modal.getByRole('status')).toContainText('Đã lưu tên');
  await expect.poll(async () => (await versions(name)).at(-1)!.name).toBe('Alice draft');
  await context.setOffline(true);
  // The API forwarding fixture bypasses browser offline mode, so fail this transport explicitly.
  await page.route('**/api/history/metadata', (route) => route.abort('internetdisconnected'));
  await modal.getByLabel('Tên phiên bản', { exact: true }).fill('Offline draft');
  await modal.getByRole('button', { name: 'Lưu tên phiên bản' }).click();
  await expect(modal.getByRole('alert')).toBeVisible();
  await expect(modal.getByRole('status')).toHaveCount(0);
  await expect(modal.getByLabel('Tên phiên bản', { exact: true })).toHaveValue('Offline draft');
  expect((await versions(name)).at(-1)!.name).toBe('Alice draft');
  await context.setOffline(false);
  await page.unroute('**/api/history/metadata');
  await modal.getByRole('button', { name: 'Lưu tên phiên bản' }).click();
  await expect(modal.getByRole('status')).toContainText('Đã lưu tên');

  let release!: () => void;
  let captured!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const reached = new Promise<void>((resolve) => { captured = resolve; });
  await page.route('**/api/history/metadata', async (route) => {
    const response = await route.fetch({ url: `${runtime.server.httpURL}/api/history/metadata` });
    captured();
    await gate;
    await route.fulfill({ response });
  });
  await modal.getByLabel('Tên phiên bản', { exact: true }).fill('Late original');
  await modal.getByRole('button', { name: 'Lưu tên phiên bản' }).click();
  await reached;
  await page.keyboard.press('Escape');
  await panel.locator('.history-version').first().click();
  await panel.getByRole('button', { name: 'Đặt tên và ghim' }).click();
  await expect(modal.getByLabel('Tên phiên bản', { exact: true })).toHaveValue('');
  release();
  await modal.getByRole('button', { name: 'Tải lại metadata' }).click();
  await expect(modal.getByRole('status')).toContainText('Đã tải lại');
  await expect(modal.getByLabel('Tên phiên bản', { exact: true })).toHaveValue('');
});

test('shows quota/missing errors and separately confirms a destructive unpin without renewing its metadata version', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  const name = `metadata-errors-${Date.now()}`;
  await seed(page, name);
  const panel = await historyPanel(page);
  await panel.getByRole('button', { name: 'Đặt tên và ghim' }).click();
  const modal = page.getByRole('dialog', { name: 'Thông tin phiên bản', exact: true });
  await modal.getByRole('button', { name: 'Ghim phiên bản', exact: true }).click();
  await expect(modal.getByRole('button', { name: 'Bỏ ghim phiên bản' })).toBeVisible();
  let requests = 0;
  let confirmed: Record<string, unknown> | undefined;
  let missing = false;
  await page.route('**/api/history/metadata', async (route) => {
    requests += 1;
    const body = route.request().postDataJSON() as Record<string, unknown>;
    if (missing) { await route.fulfill({ status: 404, json: { applied: false, error: 'snapshot-not-found' } }); return; }
    if (body.pinned === true) { await route.fulfill({ status: 409, json: { applied: false, error: 'pin-limit-reached' } }); return; }
    if (!body.confirmRemoval) { await route.fulfill({ status: 409, json: { applied: false, error: 'unpin-confirmation-required' } }); return; }
    confirmed = body;
    await route.fallback();
  });
  await modal.getByRole('button', { name: 'Bỏ ghim phiên bản' }).click();
  await expect(modal.getByRole('alert')).toContainText('dọn bản khỏi lịch sử');
  await expect(modal.getByRole('button', { name: 'Hủy bỏ ghim' })).toBeFocused();
  await page.keyboard.press('Enter');
  expect(requests).toBe(1);
  expect((await versions(name)).at(-1)!.pinned).toBe(true);
  await modal.getByRole('button', { name: 'Bỏ ghim phiên bản' }).click();
  await modal.getByRole('button', { name: 'Xác nhận bỏ ghim và dọn' }).click();
  await expect(modal.getByRole('status')).toContainText('Đã bỏ ghim');
  expect(confirmed).toMatchObject({ pinned: false, confirmRemoval: true, metadataVersion: 1 });
  await modal.getByRole('button', { name: 'Ghim phiên bản', exact: true }).click();
  await expect(modal.getByRole('alert')).toContainText('Đã đủ 20 bản ghim');
  expect((await versions(name)).at(-1)!.pinned).toBe(false);
  missing = true;
  await modal.getByLabel('Tên phiên bản', { exact: true }).fill('Missing');
  await modal.getByRole('button', { name: 'Lưu tên phiên bản' }).click();
  await expect(modal.getByRole('alert')).toContainText('hết hạn');
  await expect(modal.getByRole('button', { name: 'Lưu tên phiên bản' })).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
