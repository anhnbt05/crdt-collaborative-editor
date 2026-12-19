import { expect } from '@playwright/test';
import * as Y from 'yjs';
import { documentStorageKey } from '../../../server/src/infrastructure/persistence/documentStorageKey';
import { openDocument, selectHistoryVersion } from '../helpers/history';
import { test } from './fixture';

test('a partial-save warning survives the editor switching to the restored document', async ({ history, page }) => {
  const name = `restore-warning-${Date.now()}`;
  await openDocument(page, name, 'Alice');
  await page.locator('.tiptap-editor').fill('Original');
  await expect.poll(async () => (await history.versions(name)).length).toBe(1);
  await expect(page.locator('.sync-badge')).toContainText('Đã đồng bộ');
  await page.route('**/api/history/restore', async (route) => {
    const response = await route.fetch({ url: `${history.server.httpURL}/api/history/restore` });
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

test('restore errors explain the failure, leave room above the preview and clear on retry', async ({ history, page }) => {
  const name = crypto.randomUUID();
  await history.seed(page, name);
  await page.route('**/api/history/restore', route => route.fulfill({
    status: 503, json: { applied: false, error: 'restore-save-failed' },
  }), { times: 1 });
  const panel = await history.showOriginal(page);
  await panel.getByRole('button', { name: 'Xem toàn trang' }).click();
  const modal = page.locator('.history-modal');
  const restoreButton = modal.getByRole('button', { name: 'Khôi phục phiên bản này' });
  await restoreButton.click();
  await modal.getByRole('button', { name: 'Xác nhận khôi phục' }).click();
  const alert = modal.getByRole('alert');
  await expect(alert).toContainText('Máy chủ chưa lưu được bản khôi phục');
  await expect(page.locator('.tiptap-editor')).toHaveText('Live');
  for (const width of [1404, 320]) {
    await page.setViewportSize({ width, height: 740 });
    const message = (await alert.boundingBox())!;
    const paper = (await modal.locator('.history-modal-paper').boundingBox())!;
    expect(paper.y - message.y - message.height).toBeGreaterThanOrEqual(10);
    expect(paper.width).toBeCloseTo(message.width, 0);
  }
  await restoreButton.click();
  await expect(alert).toHaveCount(0);
  await modal.getByRole('button', { name: 'Xác nhận khôi phục' }).click();
  await expect(page.locator('.tiptap-editor')).toHaveText('Original');
  await expect.poll(async () => (await history.versions(name)).filter(entry => entry.kind === 'restore')).toHaveLength(1);
});

test('deleting the default document leaves full-page restore and metadata available for other documents', async ({ history, page }) => {
  const legacy = new Y.Doc();
  await history.catalog.register('default-doc', legacy);
  legacy.destroy();
  await history.catalog.markDeleted(documentStorageKey('default-doc'));
  const { api } = history;
  expect((await page.request.get(api)).status()).toBe(410);
  const name = crypto.randomUUID();
  await openDocument(page, name, 'A');
  const editor = page.locator('.tiptap-editor');
  await editor.fill('Phiên bản đầu');
  await expect.poll(async () => (await history.versions(name)).length).toBe(1);
  const { id } = (await history.versions(name))[0];
  await editor.fill('Bản mới');
  await expect.poll(async () => (await history.versions(name)).length).toBe(2);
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
