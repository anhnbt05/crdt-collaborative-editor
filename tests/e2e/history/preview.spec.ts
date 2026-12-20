import { expect } from '@playwright/test';
import { openHistoryPanel, selectHistoryVersion } from '../helpers/history';
import { test } from './fixture';

test('switching versions cancels the pending preview and restores only the new selection', async ({ history, page }) => {
  const name = crypto.randomUUID();
  const originalId = await history.seed(page, name);
  const [latest] = await history.versions(name);
  const panel = await openHistoryPanel(page);
  const latestPreview = (url: URL) => url.pathname === '/api/history/preview' && url.searchParams.get('id') === latest.id;
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(latestPreview, async (route) => {
    await pending;
    await route.fulfill({ json: { found: true, html: 'Live', precondition: 'outdated' } });
  });

  const request = page.waitForRequest((req) => latestPreview(new URL(req.url())));
  await selectHistoryVersion(panel, latest.id);
  const first = await request;
  const restore = panel.getByRole('button', { name: 'Khôi phục phiên bản này' });
  try {
    await expect(restore).toBeDisabled();
    await selectHistoryVersion(panel, originalId);
    await expect(panel.frameLocator('iframe').locator('body')).toHaveText('Original');
  } finally {
    release();
  }
  await expect.poll(() => first.failure()).not.toBeNull();
  await restore.click();
  const response = page.waitForResponse('**/api/history/restore');
  await page.getByRole('button', { name: 'Xác nhận khôi phục', exact: true }).click();
  const result = await response;
  expect(result.request().postDataJSON().id).toBe(originalId);
  expect(result.ok()).toBe(true);
  await expect(page.locator('.tiptap-editor')).toHaveText('Original');
});

test('refresh keeps a manually collapsed time group closed', async ({ history, page }) => {
  await history.seed(page, crypto.randomUUID());
  const panel = await openHistoryPanel(page);
  const group = panel.locator('.history-group-trigger').first();
  await expect(group).toHaveAttribute('aria-expanded', 'true');
  await group.click();
  const refresh = panel.getByRole('button', { name: 'Làm mới lịch sử' });
  const response = page.waitForResponse('**/api/history?**');
  await refresh.click();
  expect((await response).ok()).toBe(true);
  await expect(refresh).toBeEnabled();
  await expect(group).toHaveAttribute('aria-expanded', 'false');
});

test('reopening a snapshot fetches a fresh restore precondition after live edits', async ({ history, page }) => {
  const name = crypto.randomUUID();
  await history.seed(page, name);
  const panel = await history.showOriginal(page);
  await panel.getByRole('button', { name: 'Đóng lịch sử', exact: true }).click();
  await page.locator('.tiptap-editor').fill('Changed while history was closed');
  await expect.poll(async () => (await history.versions(name)).length).toBe(3);
  await history.showOriginal(page);
  await panel.getByRole('button', { name: 'Khôi phục phiên bản này' }).click();
  const response = page.waitForResponse('**/api/history/restore');
  await page.getByRole('button', { name: 'Xác nhận khôi phục', exact: true }).click();
  expect((await response).ok()).toBe(true);
  await expect(page.locator('.tiptap-editor')).toHaveText('Original');
});
