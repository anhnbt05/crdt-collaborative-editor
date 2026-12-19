import { useCollaborationServer } from './helpers/collaboration';
import { selectHistoryVersion } from './helpers/history';
import { test, expect, type Page } from '@playwright/test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type ServerRuntime } from '../../server/src/bootstrap/createServer';
import { CURRENT_CONTRACT } from '../../shared/compatibility';
import { FileDocumentPersistence } from '../../server/src/infrastructure/persistence/fileDocumentPersistence';
import { documentStorageKey } from '../../server/src/infrastructure/persistence/documentStorageKey';

let runtime: ServerRuntime;
let directory: string;
let Y: typeof import('yjs');
test.beforeAll(async () => {
  Y = await import('yjs');
  directory = await mkdtemp(join(tmpdir(), 'crdt-browser-restore-'));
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

async function open(page: Page, name: string, user: string) {
  await page.goto(`/?doc=${name}&user=${user}`);
  await expect(page.locator('.tiptap-editor')).toBeVisible();
  await expect(page.locator('.sync-badge')).toContainText('Đã đồng bộ');
}

async function content(page: Page) {
  return page.locator('.tiptap-editor').evaluate((element) => {
    const copy = element.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('.collaboration-cursor__caret').forEach((caret) => caret.remove());
    return copy.textContent;
  });
}

async function versions(name: string) {
  return (await (await fetch(`${runtime.server.httpURL}/api/history?doc=${name}`)).json()) as Array<{ id: string; kind: string }>;
}

async function preview(name: string, id: string) {
  return (await (await fetch(`${runtime.server.httpURL}/api/history/preview?doc=${name}&id=${id}`)).json()) as { precondition: string; html: string };
}

async function restore(name: string, id: string) {
  const selected = await preview(name, id);
  return fetch(`${runtime.server.httpURL}/api/history/restore`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ docName: name, id, contract: CURRENT_CONTRACT, precondition: selected.precondition }),
  });
}

test('preview, cancel, stale confirmation, explicit review and undo restore work with keyboard at 320px', async ({ page, context }) => {
  const name = `mobile-restore-${Date.now()}`;
  const bob = await context.newPage();
  await open(page, name, 'Alice');
  await open(bob, name, 'Bob');
  await page.locator('.tiptap-editor').fill('Original');
  await expect.poll(async () => (await versions(name)).length).toBe(1);
  const original = (await versions(name))[0];
  // Force the original into a different time group without waiting for a wall-clock boundary.
  // Only presentation timestamps change; snapshot identity/content and restore checks stay real.
  await context.route('**/api/history?**', async (route) => {
    const target = new URL(route.request().url());
    const response = await route.fetch({ url: `${runtime.server.httpURL}${target.pathname}${target.search}` });
    const entries = await response.json() as Array<{ id: string; timestamp: number }>;
    await route.fulfill({ response, json: entries.map((entry) => entry.id === original.id
      ? { ...entry, timestamp: Date.now() - 20 * 60 * 1000 } : entry) });
  });
  await page.locator('.tiptap-editor').fill('Live before preview');
  await expect.poll(() => content(bob)).toBe('Live before preview');
  await page.setViewportSize({ width: 320, height: 740 });
  await page.getByRole('button', { name: 'Công cụ khác', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Lịch sử phiên bản', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'Lịch sử phiên bản', exact: true });
  await selectHistoryVersion(panel, original.id);
  await expect(panel.frameLocator('iframe').locator('body')).toHaveText('Original');
  await expect(panel).toContainText('Chỉ xem');
  await panel.getByRole('button', { name: 'Khôi phục phiên bản này' }).click();
  const modal = page.locator('.history-modal');
  await expect(modal.getByRole('button', { name: 'Hủy khôi phục' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(modal).toBeVisible();
  await expect(modal.getByRole('button', { name: 'Khôi phục phiên bản này' })).toBeVisible();
  await expect.poll(() => content(bob)).toBe('Live before preview');
  await modal.getByRole('button', { name: 'Khôi phục phiên bản này' }).click();
  await bob.locator('.tiptap-editor').fill('Bob changed after preview');
  await modal.getByRole('button', { name: 'Xác nhận khôi phục', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(modal.getByRole('alert')).toContainText('có thay đổi mới');
  await expect(modal.getByRole('button', { name: 'Khôi phục phiên bản này' })).toBeDisabled();
  await expect.poll(() => content(bob)).toBe('Bob changed after preview');
  await modal.getByRole('button', { name: 'Xem lại thay đổi' }).click();
  await expect(modal).toBeHidden();
  await expect(panel).toBeHidden();
  await expect.poll(() => content(page)).toBe('Bob changed after preview');
  await expect(page.locator('.tiptap-editor')).toBeFocused();
  await page.getByRole('button', { name: 'Công cụ khác', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Lịch sử phiên bản', exact: true }).click();
  await selectHistoryVersion(panel, original.id);
  await expect(panel.frameLocator('iframe').locator('body')).toHaveText('Original');
  // Freeze the snapshot to undo to before restore/reconnection can add newer history entries.
  let beforeRestoreId = '';
  await expect.poll(async () => {
    const latest = (await versions(name))[0];
    const selected = await preview(name, latest.id);
    if (selected.html.includes('Bob changed after preview')) beforeRestoreId = latest.id;
    return selected.html;
  }).toContain('Bob changed after preview');
  await panel.getByRole('button', { name: 'Khôi phục phiên bản này' }).click();
  expect(await modal.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await modal.getByRole('button', { name: 'Xác nhận khôi phục', exact: true }).click();
  await expect.poll(() => content(page)).toBe('Original');
  await expect.poll(() => content(bob)).toBe('Original');
  await expect.poll(async () => (await versions(name))[0].kind).toBe('restore');
  await expect(bob.locator('.sync-badge')).toContainText('Đã đồng bộ');
  expect((await restore(name, beforeRestoreId)).ok).toBe(true);
  await expect.poll(() => content(bob)).toBe('Bob changed after preview');
});

for (const resume of ['reconnect', 'reload'] as const) {
  test(`Alice's offline draft stays separate after Bob restores and Alice ${resume}s`, async ({ page, browser }) => {
    const name = `offline-restore-${resume}-${Date.now()}`;
    // Separate devices must not share the draft registry or IndexedDB namespaces.
    const bobContext = await browser.newContext();
    try {
      await useCollaborationServer(bobContext, runtime.server.webSocketURL);
      await bobContext.route(url => /^\/api\/history(?:\/|$)/.test(url.pathname), async (route) => {
        const target = new URL(route.request().url());
        const response = await route.fetch({ url: `${runtime.server.httpURL}${target.pathname}${target.search}` });
        await route.fulfill({ response });
      });
      const bob = await bobContext.newPage();
      await page.setViewportSize({ width: 320, height: 740 });
      await open(page, name, 'Alice');
      await bob.goto(new URL(`/?doc=${name}&user=Bob`, page.url()).href);
      await expect(bob.locator('.sync-badge')).toContainText('Đã đồng bộ');
      await page.locator('.tiptap-editor').fill('Original');
      await expect.poll(async () => (await versions(name)).length).toBe(1);
      const original = (await versions(name))[0];
      await expect.poll(() => content(bob)).toBe('Original');
      await bob.locator('.tiptap-editor').fill('Live before restore');
      await expect.poll(() => content(page)).toBe('Live before restore');
      await expect(page.locator('.sync-badge')).toContainText('Đã đồng bộ');
      await page.locator('.status-btn.disconnect').click();
      await page.locator('.tiptap-editor').press('End');
      await page.keyboard.insertText(' offline Alice');
      await expect(page.locator('.local-save-status')).toHaveText('Đã lưu trên thiết bị');
      await bob.getByRole('button', { name: 'Lịch sử phiên bản', exact: true }).click();
      const panel = bob.getByRole('dialog', { name: 'Lịch sử phiên bản', exact: true });
      await selectHistoryVersion(panel, original.id);
      await expect(panel.frameLocator('iframe').locator('body')).toHaveText('Original');
      await panel.getByRole('button', { name: 'Khôi phục phiên bản này' }).click();
      await bob.getByRole('button', { name: 'Xác nhận khôi phục', exact: true }).click();
      await expect.poll(() => content(bob)).toBe('Original');
      await expect(bob.locator('.sync-badge')).toContainText('Đã đồng bộ');
      await expect.poll(() => content(page)).toBe('Live before restore offline Alice');
      if (resume === 'reload') await page.reload();
      else await page.locator('.status-btn.reconnect').click();
      await expect(page.getByRole('heading', { name: 'Tài liệu đã được khôi phục' })).toBeVisible();
      await expect(page.locator('.tiptap-editor')).toHaveCount(0);
      await expect.poll(() => content(bob)).toBe('Original');
      const persisted = await new FileDocumentPersistence(directory).loadRecord(name);
      expect(persisted?.restoreGeneration).toBe(1);
      await page.reload();
      await expect(page.getByRole('heading', { name: 'Bản nháp cần được giữ riêng' })).toBeVisible();
      await expect(page.getByText('Đã đồng bộ', { exact: true })).toHaveCount(0);
      const download = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Tải bản sao lưu 1 (.md)', exact: true }).click();
      const file = await download;
      expect(file.suggestedFilename()).toMatch(/\.md$/);
      const backup = await readFile(await file.path(), 'utf8');
      expect(backup).toContain('Live before restore offline Alice');
      await bob.locator('.tiptap-editor').press('End');
      await bob.keyboard.insertText(' Bob continues');
      await expect(bob.locator('.sync-badge')).toContainText('Đã đồng bộ');
      await page.getByRole('button', { name: 'Mở bản trên máy chủ', exact: true }).focus();
      await page.keyboard.press('Enter');
      await expect.poll(() => content(page)).toBe('Original Bob continues');
      await expect(page.locator('.sync-badge')).toContainText('Đã đồng bộ');
      await page.reload();
      await expect.poll(() => content(page)).toBe('Original Bob continues');
      await expect(page.locator('#draft-backups')).toBeHidden();
      await page.getByRole('button', { name: 'Công cụ khác' }).click();
      await page.getByRole('button', { name: /^Bản sao lưu/ }).click();
      await expect(page.getByRole('button', { name: 'Tải bản sao lưu 1 (.md)', exact: true })).toBeVisible();
      await expect(page.locator('.sync-badge')).toContainText('Đã đồng bộ');
      const retainedDownload = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Tải bản sao lưu 1 (.md)', exact: true }).click();
      const retainedBackup = await readFile(await (await retainedDownload).path(), 'utf8');
      expect(retainedBackup).toEqual(backup);
      await page.getByRole('button', { name: /Bản sao lưu .*Thu gọn/ }).click();
      await expect(page.locator('#draft-backups')).toBeHidden();
      const serverCopy = new Y.Doc();
      try {
        Y.applyUpdate(serverCopy, (await new FileDocumentPersistence(directory).load(name))!);
        expect(serverCopy.getXmlFragment('default').toString()).toBe(runtime.server.documents.get(name)!.getXmlFragment('default').toString());
        expect(serverCopy.getXmlFragment('default').toString()).not.toContain('offline Alice');
        expect(serverCopy.getXmlFragment('default').toString()).not.toContain('Live before restore');
      } finally { serverCopy.destroy(); }
    } finally { await bobContext.close(); }
  });
}

test('an unacknowledged online edit is kept separately at the restore boundary', async ({ page }) => {
  const name = `pending-restore-${Date.now()}`;
  await open(page, name, 'Alice');
  await page.locator('.tiptap-editor').fill('Original');
  await expect.poll(async () => (await versions(name)).length).toBe(1);
  await expect(page.locator('.sync-badge')).toContainText('Đã đồng bộ');
  // Hold outgoing network writes while keeping the socket open and incoming close events intact.
  await page.evaluate(() => { WebSocket.prototype.send = () => {}; });
  await page.locator('.tiptap-editor').press('End');
  await page.keyboard.insertText(' pending online edit');
  await expect(page.locator('.sync-badge')).not.toContainText('Đã đồng bộ');
  expect((await restore(name, (await versions(name))[0].id)).ok).toBe(true);
  await expect(page.getByRole('heading', { name: 'Tài liệu đã được khôi phục' })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Tải bản sao lưu 1 (.md)', exact: true }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.md$/);
  const backup = await readFile(await file.path(), 'utf8');
  expect(backup).toContain('pending online edit');
  const serverCopy = new Y.Doc();
  Y.applyUpdate(serverCopy, (await new FileDocumentPersistence(directory).load(name))!);
  expect(serverCopy.getXmlFragment('default').toString()).not.toContain('pending online edit');
  serverCopy.destroy();
});

test('acknowledging an earlier edit does not mark a later unsent edit as synced or follow a restore', async ({ page }) => {
  const name = `acknowledgement-restore-${Date.now()}`;
  let holdIncoming = false;
  let holdOutgoing = false;
  let heldOutgoing = 0;
  const incoming: Array<() => void> = [];
  await page.routeWebSocket('**', (socket) => {
    const upstream = socket.connectToServer();
    upstream.onMessage((message) => {
      if (holdIncoming) incoming.push(() => socket.send(message));
      else socket.send(message);
    });
    socket.onMessage((message) => {
      if (holdOutgoing) heldOutgoing += 1;
      else upstream.send(message);
    });
  });
  await open(page, name, 'Alice');
  await page.locator('.tiptap-editor').fill('Original');
  await expect.poll(async () => (await versions(name)).length).toBe(1);
  const original = (await versions(name))[0];
  await expect(page.locator('.sync-badge')).toContainText('Đã đồng bộ');
  holdIncoming = true;
  await page.locator('.tiptap-editor').press('End');
  await page.keyboard.insertText(' accepted first');
  await expect.poll(() => runtime.server.documents.get(name)?.getXmlFragment('default').toString())
    .toContain('Original accepted first');
  await expect.poll(() => incoming.length).toBeGreaterThan(0);
  holdOutgoing = true;
  await page.keyboard.insertText(' pending second');
  expect(heldOutgoing).toBeGreaterThan(0);
  holdIncoming = false;
  incoming.splice(0).forEach((deliver) => deliver());
  expect((await restore(name, original.id)).ok).toBe(true);
  await expect(page.getByRole('heading', { name: 'Tài liệu đã được khôi phục' })).toBeVisible();
  await expect(page.getByText('Đã đồng bộ', { exact: true })).toHaveCount(0);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Tải bản sao lưu 1 (.md)', exact: true }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.md$/);
  const backup = await readFile(await file.path(), 'utf8');
  expect(backup).toContain('Original accepted first pending second');
});

test('a partial-save warning survives the editor switching to the restored document', async ({ page }) => {
  const name = `restore-warning-${Date.now()}`;
  await open(page, name, 'Alice');
  await page.locator('.tiptap-editor').fill('Original');
  await expect.poll(async () => (await versions(name)).length).toBe(1);
  await expect(page.locator('.sync-badge')).toContainText('Đã đồng bộ');
  await page.route('**/api/history/restore', async (route) => {
    const response = await route.fetch({ url: `${runtime.server.httpURL}/api/history/restore` });
    expect(response.ok()).toBe(true);
    await route.fulfill({ status: 503, contentType: 'application/json',
      body: JSON.stringify({ applied: true, error: 'restore-applied-history-unavailable' }) });
  });
  await page.getByRole('button', { name: 'Lịch sử phiên bản', exact: true }).click();
  await page.locator('.history-version').last().click();
  await expect(page.frameLocator('.history-preview iframe').locator('body')).toContainText('Original');
  await page.getByRole('button', { name: 'Khôi phục phiên bản này' }).click();
  await page.getByRole('button', { name: 'Xác nhận khôi phục', exact: true }).click();
  await expect(page.locator('.editor-session > [role="alert"]')).toContainText('Nội dung đã được khôi phục');
  await expect(page.locator('.tiptap-editor')).toHaveText('Original');
});

test('restore errors explain the failure, leave room above the preview and clear on retry', async ({ page }) => {
  const name = crypto.randomUUID();
  await open(page, name, 'Alice');
  await page.locator('.tiptap-editor').fill('Original');
  await expect.poll(async () => (await versions(name)).length).toBe(1);
  await page.route('**/api/history/restore', route => route.fulfill({
    status: 503, json: { applied: false, error: 'restore-save-failed' },
  }), { times: 1 });
  await page.getByRole('button', { name: 'Lịch sử phiên bản', exact: true }).click();
  await page.locator('.history-version').first().click();
  await page.getByRole('button', { name: 'Xem toàn trang' }).click();
  const modal = page.locator('.history-modal');
  const restoreButton = modal.getByRole('button', { name: 'Khôi phục phiên bản này' });
  await restoreButton.click();
  await modal.getByRole('button', { name: 'Xác nhận khôi phục' }).click();
  const alert = modal.getByRole('alert');
  await expect(alert).toContainText('Máy chủ chưa lưu được bản khôi phục');
  for (const width of [1404, 320]) {
    await page.setViewportSize({ width, height: 740 });
    const message = (await alert.boundingBox())!;
    const paper = (await modal.locator('.history-modal-paper').boundingBox())!;
    expect(paper.y - message.y - message.height).toBeGreaterThanOrEqual(10);
    expect(paper.width).toBeCloseTo(message.width, 0);
  }
  await restoreButton.click();
  await expect(alert).toHaveCount(0);
});

test('competing restores share one precondition and online clients follow the single winner', async ({ page, context }) => {
  const name = `competing-restore-${Date.now()}`;
  const bob = await context.newPage();
  await open(page, name, 'Alice');
  await open(bob, name, 'Bob');
  await page.locator('.tiptap-editor').fill('Original');
  await expect.poll(async () => (await versions(name)).length).toBe(1);
  const { id } = (await versions(name))[0];
  await expect(page.locator('.sync-badge')).toContainText('Đã đồng bộ');
  await expect(bob.locator('.sync-badge')).toContainText('Đã đồng bộ');
  const selected = await (await fetch(`${runtime.server.httpURL}/api/history/preview?doc=${name}&id=${id}`)).json() as { precondition: string };
  const request = { data: { docName: name, id, contract: CURRENT_CONTRACT, precondition: selected.precondition } };
  const responses = await Promise.all([
    page.request.post(`${runtime.server.httpURL}/api/history/restore`, request),
    bob.request.post(`${runtime.server.httpURL}/api/history/restore`, request),
  ]);
  expect(responses.map((response) => response.status()).sort()).toEqual([200, 409]);
  await expect.poll(() => content(page)).toBe('Original');
  await expect.poll(() => content(bob)).toBe('Original');
  await expect(page.locator('.sync-badge')).toContainText('Đã đồng bộ');
  await expect(bob.locator('.sync-badge')).toContainText('Đã đồng bộ');
  expect((await versions(name)).filter((entry) => entry.kind === 'restore')).toHaveLength(1);
});

test('deleting the default document leaves full-page restore and metadata available for other documents', async ({ page }) => {
  const legacy = new Y.Doc();
  await runtime.catalog.register('default-doc', legacy);
  legacy.destroy();
  await runtime.catalog.markDeleted(documentStorageKey('default-doc'));
  const api = runtime.server.httpURL + '/api/history';
  expect((await page.request.get(api)).status()).toBe(410);
  const name = crypto.randomUUID();
  await open(page, name, 'A');
  const editor = page.locator('.tiptap-editor');
  await editor.fill('Phiên bản đầu');
  await expect.poll(async () => (await versions(name)).length).toBe(1);
  const { id } = (await versions(name))[0];
  await editor.fill('Bản mới');
  await expect.poll(async () => (await versions(name)).length).toBe(2);
  await page.getByRole('button', { name: 'Lịch sử phiên bản', exact: true }).click();
  const panel = page.locator('.history-panel');
  await selectHistoryVersion(panel, id);
  await panel.getByRole('button', { name: 'Xem toàn trang' }).click();
  const modal = page.locator('.history-modal');
  await expect(modal.frameLocator('iframe').locator('body')).toHaveText('Phiên bản đầu');
  await modal.getByRole('button', { name: 'Khôi phục phiên bản này' }).click();
  const response = page.waitForResponse('**/api/history/restore');
  await modal.getByRole('button', { name: 'Xác nhận khôi phục' }).click();
  expect(await (await response).json()).toMatchObject({ applied: true });
  await expect(editor).toHaveText('Phiên bản đầu');
  await page.reload();
  await expect(editor).toHaveText('Phiên bản đầu');
  const metadata = await page.request.post(api + '/metadata', {
    data: { docName: name, id, metadataVersion: 0, name: 'Bản gốc', pinned: true },
  });
  expect(await metadata.json()).toMatchObject({ applied: true, entry: { name: 'Bản gốc', pinned: true } });
  for (const route of ['metadata', 'restore']) {
    const deleted = await page.request.post(api + '/' + route, { data: { docName: 'default-doc', id } });
    expect(deleted.status()).toBe(410);
  }
});
