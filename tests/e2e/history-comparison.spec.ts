import type { Doc } from 'yjs';
import { yjsHistoryDocuments } from '../../server/src/infrastructure/collaboration/yjsHistoryDocuments';
import { useCollaborationServer } from './helpers/collaboration';
import { selectHistoryVersion } from './helpers/history';
import { test, expect, type Locator, type Page } from '@playwright/test';
import { THEMES } from '../../client/src/shared/theme/themes';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type ServerRuntime } from '../../server/src/bootstrap/createServer';
import type { HistoryEntry } from '../../client/src/features/history/model/historyModel';
import { FileHistoryStore } from '../../server/src/infrastructure/persistence/fileHistoryStore';
import { FileDocumentPersistence } from '../../server/src/infrastructure/persistence/fileDocumentPersistence';
import { VersionHistoryService } from '../../server/src/application/services/versionHistory';
import { seedRichDocument } from '../src/crdt-structure';

let runtime: ServerRuntime;
let directory: string;
let Y: typeof import('yjs');
let seedService: VersionHistoryService<Doc>;
test.beforeAll(async () => {
  Y = await import('yjs');
  directory = await mkdtemp(join(tmpdir(), 'crdt-browser-comparison-'));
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

async function open(page: Page, name: string, user = 'Alice') {
  await page.goto(`/?doc=${name}&user=${user}`);
  await expect(page.locator('.sync-badge')).toContainText('Đã đồng bộ');
}
async function versions(name: string) {
  const response = await fetch(`${runtime.server.httpURL}/api/history?${new URLSearchParams({ doc: name })}`);
  return await response.json() as HistoryEntry[];
}
async function showHistory(page: Page, originalText = 'Original') {
  const more = page.getByRole('button', { name: 'Công cụ khác', exact: true });
  if (await more.isVisible()) await more.click();
  await page.getByRole('button', { name: 'Lịch sử phiên bản', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'Lịch sử phiên bản', exact: true });
  const name = new URL(page.url()).searchParams.get('doc')!;
  const original = (await versions(name)).at(-1)!;
  await selectHistoryVersion(panel, original.id);
  await expect(panel.frameLocator('iframe').locator('body')).toHaveText(originalText);
  return panel;
}
async function seed(page: Page, name: string, originalText = 'Original', liveText = 'Live before compare') {
  const document = new Y.Doc();
  try {
    seedRichDocument(document, [{ text: originalText }]);
    await seedService.save(name, document);
  } finally { document.destroy(); }
  await open(page, name);
  await expect(page.locator('.tiptap-editor')).toHaveText(originalText);
  await page.locator('.tiptap-editor').fill(liveText);
  await expect.poll(async () => (await versions(name)).length).toBe(2);
  return (await versions(name)).at(-1)!.id;
}

async function expectReadableChanges(body: Locator) {
  const contrasts = await body.locator('[data-change]').evaluateAll((changes) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const context = canvas.getContext('2d')!;
    const luminance = (color: string) => {
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      const channels = [...context.getImageData(0, 0, 1, 1).data].slice(0, 3)
        .map((channel) => channel / 255)
        .map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
      return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
    };
    return changes.map((change) => {
      const style = getComputedStyle(change);
      const foreground = luminance(style.color);
      const background = luminance(style.backgroundColor);
      return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
    });
  });
  expect(contrasts.length).toBeGreaterThan(0);
  for (const contrast of contrasts) expect(contrast).toBeGreaterThanOrEqual(4.5);
}

test('readonly comparison works at 320px, freezes live, ignores profiles and preserves restore conflict', async ({ page, context }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  const name = `compare-mobile-${Date.now()}`;
  const originalId = await seed(page, name);
  const bob = await context.newPage();
  await open(bob, name, 'Bob');
  const panel = await showHistory(page);
  const before = Y.encodeStateAsUpdate(runtime.server.documents.get(name)!);
  const snapshots = await versions(name);
  let restoreRequests = 0;
  page.on('request', (request) => { if (request.url().includes('/api/history/restore')) restoreRequests += 1; });
  await panel.getByRole('button', { name: 'So sánh phiên bản' }).focus();
  await page.keyboard.press('Enter');
  const modal = page.getByRole('dialog', { name: 'So sánh nội dung', exact: true });
  const body = modal.frameLocator('iframe').locator('body');
  await expect(body).toContainText('Live before compare');
  await expect(body.locator('del[data-change="removed"]')).toHaveText('Original');
  await expect(body.locator('ins[data-change="added"]')).toHaveText('Live before compare');
  await expect(body).not.toContainText('Đã xóa');
  await expect(body).not.toContainText('Đã thêm');
  await expect(body.locator('del')).toHaveCSS('text-decoration-line', 'line-through');
  await expectReadableChanges(body);
  await expect(modal.getByRole('button', { name: 'Đóng so sánh' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(modal.getByLabel('Từ', { exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(modal.getByLabel('Đến', { exact: true })).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(await body.evaluate((element) => element.scrollWidth <= element.ownerDocument.documentElement.clientWidth)).toBe(true);
  await body.evaluate(() => document.fonts.ready);
  await expect(body.locator('[data-change="removed"]')).toBeInViewport();
  await body.screenshot({ path: test.info().outputPath('comparison-content.png') });
  await page.screenshot({ path: test.info().outputPath('comparison-mobile.png') });
  expect(Y.encodeStateAsUpdate(runtime.server.documents.get(name)!)).toEqual(before);
  expect(await versions(name)).toEqual(snapshots);
  expect(restoreRequests).toBe(0);
  runtime.server.documents.get(name)!.getMap('userProfiles').set('comparison-profile', 'Renamed');
  await page.waitForResponse((response) => response.url().includes('/api/history/revision'));
  await expect(modal.getByText(/Có thay đổi mới/)).toHaveCount(0);
  await bob.locator('.tiptap-editor').fill('Bob changed after capture');
  await expect(modal.getByText(/Có thay đổi mới/)).toBeVisible();
  await expect(body).toContainText('Live before compare');
  await expect(body).not.toContainText('Bob changed after capture');
  await modal.getByRole('button', { name: 'Làm mới so sánh' }).focus();
  await page.keyboard.press('Enter');
  await expect(body).toContainText('Bob changed after capture');
  await expect(modal.getByText(/Có thay đổi mới/)).toHaveCount(0);
  await modal.getByLabel('Đến', { exact: true }).selectOption(originalId);
  await expect(modal.getByText('Nội dung giống nhau. Định dạng có thể khác.')).toBeVisible();
  await modal.getByLabel('Từ', { exact: true }).selectOption('live');
  await expect(body.locator('[data-change="removed"]')).toContainText('Bob changed after capture');
  await expect(body.locator('[data-change="added"]')).toContainText('Original');
  await page.keyboard.press('Escape');
  await expect(modal).toBeHidden();
  await expect(panel.getByRole('button', { name: 'So sánh phiên bản' })).toBeFocused();
  expect(restoreRequests).toBe(0);
  await panel.getByRole('button', { name: 'Khôi phục phiên bản này' }).click();
  await page.getByRole('button', { name: 'Xác nhận khôi phục', exact: true }).click();
  await expect(page.locator('.history-modal').getByRole('alert')).toContainText('có thay đổi mới');
  expect(restoreRequests).toBe(1);
});

test('detects live changes during loading and rejects older responses after source changes', async ({ page, context }) => {
  const name = `compare-race-${Date.now()}`;
  const id = await seed(page, name);
  const bob = await context.newPage();
  await open(bob, name, 'Bob');
  const panel = await showHistory(page);
  let release!: () => void;
  let captured!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const reached = new Promise<void>((resolve) => { captured = resolve; });
  let hold = true;
  await page.route('**/api/history/compare?**', async (route) => {
    const url = new URL(route.request().url());
    const response = await route.fetch({ url: `${runtime.server.httpURL}${url.pathname}${url.search}` });
    if (hold) { hold = false; captured(); await gate; }
    await route.fulfill({ response });
  });
  await panel.getByRole('button', { name: 'So sánh phiên bản' }).click();
  await reached;
  await bob.locator('.tiptap-editor').fill('Changed while loading');
  await expect.poll(() => runtime.server.documents.get(name)!.getXmlFragment('default').toString()).toContain('Changed while loading');
  release();
  const modal = page.locator('.history-comparison');
  await expect(modal.frameLocator('iframe').locator('body')).toContainText('Live before compare');
  await expect(modal.getByText(/Có thay đổi mới/)).toBeVisible();
  let releaseOld!: () => void;
  let oldCaptured!: () => void;
  const oldGate = new Promise<void>((resolve) => { releaseOld = resolve; });
  const oldReached = new Promise<void>((resolve) => { oldCaptured = resolve; });
  await page.route('**/api/history/compare?**', async (route) => {
    const url = new URL(route.request().url());
    const response = await route.fetch({ url: `${runtime.server.httpURL}${url.pathname}${url.search}` });
    if (url.searchParams.get('to') === 'live') { oldCaptured(); await oldGate; }
    await route.fulfill({ response });
  });
  await modal.getByRole('button', { name: 'Làm mới so sánh' }).click();
  await oldReached;
  await modal.getByLabel('Đến', { exact: true }).selectOption(id);
  await expect(modal.getByText('Nội dung giống nhau. Định dạng có thể khác.')).toBeVisible();
  releaseOld();
  await expect(modal.getByLabel('Đến', { exact: true })).toHaveValue(id);
  await expect(modal.frameLocator('iframe').locator('body')).toHaveText('Original');
  await expect(modal.getByText(/Có thay đổi mới/)).toHaveCount(0);
});

test('does not use pending local text, and keeps selected sources through missing/error/retry and empty live', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  const name = `compare-pending-${Date.now()}`;
  const id = await seed(page, name);
  await page.evaluate(() => { WebSocket.prototype.send = () => {}; });
  await page.locator('.tiptap-editor').press('End');
  await page.keyboard.insertText(' unsent local draft');
  const panel = await showHistory(page);
  let status = 503;
  await page.route('**/api/history/compare?**', async (route) => {
    if (status !== 200) await route.fulfill({ status, json: { error: status === 404 ? 'snapshot-not-found' : 'comparison-unavailable' } });
    else await route.fallback();
  });
  await panel.getByRole('button', { name: 'So sánh phiên bản' }).click();
  const modal = page.locator('.history-comparison');
  await expect(modal.getByRole('alert')).toContainText('Không tải được');
  await expect(modal.locator('iframe')).toHaveCount(0);
  await expect(modal.getByText('Nội dung giống nhau. Định dạng có thể khác.')).toHaveCount(0);
  status = 404;
  await modal.getByRole('button', { name: 'Thử lại so sánh' }).click();
  await expect(modal.getByRole('alert')).toContainText('hết hạn');
  await expect(modal.getByLabel('Từ', { exact: true })).toHaveValue(id);
  status = 200;
  await modal.getByRole('button', { name: 'Thử lại so sánh' }).focus();
  await page.keyboard.press('Enter');
  const body = modal.frameLocator('iframe').locator('body');
  await expect(body).toContainText('Live before compare');
  await expect(body).not.toContainText('unsent local draft');
  status = 503;
  await modal.getByRole('button', { name: 'Làm mới so sánh' }).click();
  await expect(modal.getByRole('alert')).toContainText('Đang giữ kết quả của lần tải trước');
  await expect(body).toContainText('Live before compare');
  await expect(modal.getByLabel('Từ', { exact: true })).toHaveValue(id);
  status = 200;
  await modal.getByRole('button', { name: 'Thử lại so sánh' }).click();
  await expect(modal.getByRole('alert')).toHaveCount(0);
  await expect(modal.getByRole('button', { name: 'Làm mới so sánh' })).toBeEnabled();
  const active = runtime.server.documents.get(name)!;
  active.getXmlFragment('default').delete(0, active.getXmlFragment('default').length);
  await expect(modal.getByText(/Có thay đổi mới/)).toBeVisible();
  await modal.getByRole('button', { name: 'Làm mới so sánh' }).click();
  await expect(body.locator('[data-change="removed"]')).toContainText('Original');
  await expect(body.locator('[data-change="added"]')).toHaveCount(0);
});

test('scrolls long comparison and preview content by keyboard, traps focus and closes with Escape', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  const name = `compare-keyboard-${Date.now()}`;
  await seed(page, name);
  await page.locator('.tiptap-editor').fill(Array.from({ length: 80 }, (_, index) => `Đoạn ${index + 1}`).join('\n'));
  await expect.poll(async () => (await versions(name)).length).toBe(3);
  const panel = await showHistory(page);
  await panel.getByRole('button', { name: 'So sánh phiên bản' }).click();
  const modal = page.locator('.history-comparison');
  const frame = modal.locator('iframe');
  const body = modal.frameLocator('iframe').locator('body');
  await expect(body).toContainText('Đoạn 80');
  await modal.getByRole('button', { name: 'Làm mới so sánh' }).focus();
  await page.keyboard.press('Tab');
  await expect(frame).toBeFocused();
  await page.keyboard.press('PageDown');
  await expect.poll(() => body.evaluate((element) => element.ownerDocument.scrollingElement!.scrollTop)).toBeGreaterThan(0);
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End');
  await expect(body.locator('[data-change="added"]').last()).toBeInViewport();
  await page.keyboard.press('Shift+Tab');
  await expect(modal.getByRole('button', { name: 'Làm mới so sánh' })).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(modal.getByRole('button', { name: 'Đóng so sánh' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(frame).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(modal).toBeHidden();
  await expect(panel.getByRole('button', { name: 'So sánh phiên bản' })).toBeFocused();

  await panel.locator('.history-version').first().click();
  await expect(panel.frameLocator('iframe').locator('body')).toContainText('Đoạn 80');
  await panel.getByRole('button', { name: 'Xem toàn trang', exact: true }).click();
  const preview = page.locator('.history-modal');
  const previewBody = preview.frameLocator('iframe').locator('body');
  await expect(previewBody).toContainText('Đoạn 80');
  await page.keyboard.press('Tab');
  await expect(preview.locator('iframe')).toBeFocused();
  await page.keyboard.press('PageDown');
  await expect.poll(() => previewBody.evaluate((element) => element.ownerDocument.scrollingElement!.scrollTop)).toBeGreaterThan(0);
  await page.keyboard.press('Escape');
  await expect(preview).toBeHidden();
  await expect(panel.getByRole('button', { name: 'Xem toàn trang', exact: true })).toBeFocused();
});

for (const viewport of [
  { width: 320, height: 568 },
  { width: 375, height: 667 },
  { width: 390, height: 844 },
  { width: 600, height: 800 },
  { width: 601, height: 800 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1440, height: 900 },
  { width: 844, height: 390 },
  { width: 667, height: 375 },
]) {
  test(`comparison fits and its arrow follows the sources at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const name = `compare-layout-${crypto.randomUUID()}`;
    const original = 'Tôi thích mèo và cà phê.';
    const id = await seed(page, name, original, 'Tôi thích chó và cà phê.');
    const entry = (await versions(name)).find((version) => version.id === id)!;
    await seedService.updateMetadata(name, id, {
      metadataVersion: entry.metadataVersion, name: 'Tên phiên bản rất dài để kiểm tra hiển thị trên màn hình nhỏ '.repeat(2).slice(0, 80),
    });
    const panel = await showHistory(page, original);
    await panel.getByRole('button', { name: 'So sánh phiên bản' }).click();
    const modal = page.getByRole('dialog', { name: 'So sánh nội dung', exact: true });
    const body = modal.frameLocator('iframe').locator('body');
    await expect(body.locator('p')).toHaveCount(1);
    await expect(body.locator('del')).toHaveText('mèo');
    await expect(body.locator('ins')).toHaveText('chó');
    await expect(modal).toBeInViewport({ ratio: 1 });
    for (const selector of ['.history-comparison-controls', '.history-modal-body']) {
      expect(await modal.locator(selector).evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    }
    expect(await body.evaluate((element) => element.scrollWidth <= element.ownerDocument.documentElement.clientWidth)).toBe(true);
    const geometry = await modal.locator('.history-comparison-sources').evaluate((element) => {
      const from = element.querySelectorAll('select')[0].getBoundingClientRect();
      const to = element.querySelectorAll('select')[1].getBoundingClientRect();
      const arrow = element.querySelector('svg')!.getBoundingClientRect();
      return {
        from: { x: from.x, y: from.y, right: from.right, bottom: from.bottom, centerY: from.y + from.height / 2 },
        to: { x: to.x, y: to.y, right: to.right, centerY: to.y + to.height / 2 },
        arrow: { x: arrow.x, y: arrow.y, right: arrow.right, bottom: arrow.bottom, centerX: arrow.x + arrow.width / 2, centerY: arrow.y + arrow.height / 2 },
        width: element.clientWidth,
        direction: getComputedStyle(element.querySelector('svg')!).transform,
      };
    });
    if (viewport.width <= 600) {
      expect(geometry.arrow.y).toBeGreaterThan(geometry.from.bottom);
      expect(geometry.arrow.bottom).toBeLessThan(geometry.to.y);
      expect(Math.abs(geometry.arrow.centerX - (geometry.from.x + geometry.from.right) / 2)).toBeLessThan(1);
      expect(geometry.direction).toBe('none');
    } else {
      expect(Math.abs(geometry.arrow.centerY - geometry.from.centerY)).toBeLessThan(1);
      expect(Math.abs(geometry.arrow.centerY - geometry.to.centerY)).toBeLessThan(1);
      expect(geometry.arrow.x).toBeGreaterThan(geometry.from.right);
      expect(geometry.arrow.right).toBeLessThan(geometry.to.x);
      expect(geometry.direction).toBe('matrix(0, -1, 1, 0, 0, 0)');
    }
    await modal.getByRole('button', { name: 'Làm mới so sánh' }).scrollIntoViewIfNeeded();
    await expect(modal.getByRole('button', { name: 'Làm mới so sánh' })).toBeInViewport();
    await body.scrollIntoViewIfNeeded();
    await expect(body.locator('ins')).toBeInViewport();
    await expect(modal.locator('#history-comparison-title')).toBeInViewport({ ratio: 1 });
    await expect(modal.getByRole('button', { name: 'Đóng so sánh' })).toBeInViewport({ ratio: 1 });
    expect(await modal.evaluate((element) => element.scrollTop)).toBe(0);
    await page.screenshot({ path: test.info().outputPath('comparison-layout.png') });
  });
}

test('changed words stay readable and use red deletion and green insertion in all themes', async ({ page }) => {
  const name = `compare-themes-${crypto.randomUUID()}`;
  await seed(page, name);
  const panel = await showHistory(page);
  for (const theme of THEMES) {
    await page.getByRole('button', { name: 'Chọn chủ đề giao diện', exact: true }).click();
    await page.getByRole('option').filter({ hasText: theme.label }).click();
    await panel.getByRole('button', { name: 'So sánh phiên bản' }).click();
    const modal = page.getByRole('dialog', { name: 'So sánh nội dung', exact: true });
    const body = modal.frameLocator('iframe').locator('body');
    await expect(body.locator('del')).toHaveText('Original');
    await expect(body.locator('del')).toHaveCSS('text-decoration-line', 'line-through');
    await expect(body.locator('ins')).toHaveCSS('text-decoration-line', 'none');
    const colors = await body.locator('[data-change]').evaluateAll((changes) => changes.map((change) => ({
      kind: change.getAttribute('data-change'),
      rgb: getComputedStyle(change).color.match(/\d+/g)!.map(Number),
    })));
    for (const { kind, rgb: [red, green, blue] } of colors) {
      if (kind === 'removed') expect(red).toBeGreaterThan(Math.max(green, blue));
      else expect(green).toBeGreaterThan(Math.max(red, blue));
    }
    await expectReadableChanges(body);
    await page.screenshot({ path: test.info().outputPath(`comparison-${theme.id}.png`) });
    await modal.getByRole('button', { name: 'Đóng so sánh' }).click();
  }
});
