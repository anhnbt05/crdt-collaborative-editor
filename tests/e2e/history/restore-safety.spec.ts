import { expect } from '@playwright/test';
import { CURRENT_CONTRACT } from '../../../shared/compatibility';
import { editorText, openDocument, selectHistoryVersion } from '../helpers/history';
import { test } from './fixture';

test('preview, cancel, stale confirmation, explicit review and undo restore work with keyboard at 320px', async ({ history, page, context }) => {
  const name = `mobile-restore-${Date.now()}`;
  const bob = await context.newPage();
  await openDocument(page, name, 'Alice');
  await openDocument(bob, name, 'Bob');
  await page.locator('.tiptap-editor').fill('Original');
  await expect.poll(async () => (await history.versions(name)).length).toBe(1);
  const original = (await history.versions(name))[0];
  // Force the original into a different time group without waiting for a wall-clock boundary.
  // Only presentation timestamps change; snapshot identity/content and restore checks stay real.
  await context.route('**/api/history?**', async (route) => {
    const target = new URL(route.request().url());
    const response = await route.fetch({ url: `${history.server.httpURL}${target.pathname}${target.search}` });
    const entries = await response.json() as Array<{ id: string; timestamp: number }>;
    await route.fulfill({ response, json: entries.map((entry) => entry.id === original.id
      ? { ...entry, timestamp: Date.now() - 20 * 60 * 1000 } : entry) });
  });
  await page.locator('.tiptap-editor').fill('Live before preview');
  await expect.poll(() => editorText(bob)).toBe('Live before preview');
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
  await expect.poll(() => editorText(bob)).toBe('Live before preview');
  await modal.getByRole('button', { name: 'Khôi phục phiên bản này' }).click();
  await bob.locator('.tiptap-editor').fill('Bob changed after preview');
  await modal.getByRole('button', { name: 'Xác nhận khôi phục', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(modal.getByRole('alert')).toContainText('có thay đổi mới');
  await expect(modal.getByRole('button', { name: 'Khôi phục phiên bản này' })).toBeDisabled();
  await expect.poll(() => editorText(bob)).toBe('Bob changed after preview');
  await modal.getByRole('button', { name: 'Xem lại thay đổi' }).click();
  await expect(modal).toBeHidden();
  await expect(panel).toBeHidden();
  await expect.poll(() => editorText(page)).toBe('Bob changed after preview');
  await expect(page.locator('.tiptap-editor')).toBeFocused();
  await page.getByRole('button', { name: 'Công cụ khác', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Lịch sử phiên bản', exact: true }).click();
  await selectHistoryVersion(panel, original.id);
  await expect(panel.frameLocator('iframe').locator('body')).toHaveText('Original');
  // Freeze the snapshot to undo to before restore/reconnection can add newer history entries.
  let beforeRestoreId = '';
  await expect.poll(async () => {
    const latest = (await history.versions(name))[0];
    const selected = await history.preview(name, latest.id);
    if (selected.html.includes('Bob changed after preview')) beforeRestoreId = latest.id;
    return selected.html;
  }).toContain('Bob changed after preview');
  await panel.getByRole('button', { name: 'Khôi phục phiên bản này' }).click();
  expect(await modal.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await modal.getByRole('button', { name: 'Xác nhận khôi phục', exact: true }).click();
  await expect.poll(() => editorText(page)).toBe('Original');
  await expect.poll(() => editorText(bob)).toBe('Original');
  await expect.poll(async () => (await history.versions(name))[0].kind).toBe('restore');
  await expect(bob.locator('.sync-badge')).toContainText('Đã đồng bộ');
  expect((await history.restore(name, beforeRestoreId)).ok).toBe(true);
  await expect.poll(() => editorText(bob)).toBe('Bob changed after preview');
});

test('competing restores share one precondition and online clients follow the single winner', async ({ history, page, context }) => {
  const name = `competing-restore-${Date.now()}`;
  const bob = await context.newPage();
  await openDocument(page, name, 'Alice');
  await openDocument(bob, name, 'Bob');
  await page.locator('.tiptap-editor').fill('Original');
  // Initial presence and empty-editor updates may persist before the first text edit.
  let id = '';
  await expect.poll(async () => {
    for (const version of await history.versions(name)) {
      if ((await history.preview(name, version.id)).html.includes('Original')) {
        id = version.id;
        return true;
      }
    }
    return false;
  }).toBe(true);
  await expect(page.locator('.sync-badge')).toContainText('Đã đồng bộ');
  await expect(bob.locator('.sync-badge')).toContainText('Đã đồng bộ');
  const selected = await history.preview(name, id);
  const request = { data: { docName: name, id, contract: CURRENT_CONTRACT, precondition: selected.precondition } };
  const responses = await Promise.all([
    page.request.post(`${history.server.httpURL}/api/history/restore`, request),
    bob.request.post(`${history.server.httpURL}/api/history/restore`, request),
  ]);
  expect(responses.map((response) => response.status()).sort()).toEqual([200, 409]);
  await expect.poll(() => editorText(page)).toBe('Original');
  await expect.poll(() => editorText(bob)).toBe('Original');
  await expect(page.locator('.sync-badge')).toContainText('Đã đồng bộ');
  await expect(bob.locator('.sync-badge')).toContainText('Đã đồng bộ');
  expect((await history.versions(name)).filter((entry) => entry.kind === 'restore')).toHaveLength(1);
});
