import { expect } from '@playwright/test';
import * as Y from 'yjs';
import { downloadBackup, editorText, openDocument, selectHistoryVersion } from '../helpers/history';
import { test } from './fixture';

for (const resume of ['reconnect', 'reload'] as const) {
  test(`Alice's offline draft stays separate after Bob restores and Alice ${resume}s`, async ({ history, page, browser }) => {
    const name = `offline-restore-${resume}-${Date.now()}`;
    // Separate devices must not share the draft registry or IndexedDB namespaces.
    const bobContext = await browser.newContext();
    try {
      await history.attach(bobContext);
      const bob = await bobContext.newPage();
      await page.setViewportSize({ width: 320, height: 740 });
      await openDocument(page, name, 'Alice');
      await bob.goto(new URL(`/?doc=${name}&user=Bob`, page.url()).href);
      await expect(bob.locator('.sync-badge')).toContainText('Đã đồng bộ');
      await page.locator('.tiptap-editor').fill('Original');
      await expect.poll(async () => (await history.versions(name)).length).toBe(1);
      const original = (await history.versions(name))[0];
      await expect.poll(() => editorText(bob)).toBe('Original');
      await bob.locator('.tiptap-editor').fill('Live before restore');
      await expect.poll(() => editorText(page)).toBe('Live before restore');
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
      await expect.poll(() => editorText(bob)).toBe('Original');
      await expect(bob.locator('.sync-badge')).toContainText('Đã đồng bộ');
      await expect.poll(() => editorText(page)).toBe('Live before restore offline Alice');
      if (resume === 'reload') await page.reload();
      else await page.locator('.status-btn.reconnect').click();
      await expect(page.getByRole('heading', { name: 'Tài liệu đã được khôi phục' })).toBeVisible();
      await expect(page.locator('.tiptap-editor')).toHaveCount(0);
      await expect.poll(() => editorText(bob)).toBe('Original');
      const persisted = await history.persistence.loadRecord(name);
      expect(persisted?.restoreGeneration).toBe(1);
      await page.reload();
      await expect(page.getByRole('heading', { name: 'Bản nháp cần được giữ riêng' })).toBeVisible();
      await expect(page.getByText('Đã đồng bộ', { exact: true })).toHaveCount(0);
      const backup = await downloadBackup(page);
      expect(backup).toContain('Live before restore offline Alice');
      await bob.locator('.tiptap-editor').press(process.platform === 'darwin' ? 'Meta+ArrowRight' : 'End');
      await bob.keyboard.insertText(' Bob continues');
      await expect(bob.locator('.sync-badge')).toContainText('Đã đồng bộ');
      await page.getByRole('button', { name: 'Mở bản trên máy chủ', exact: true }).focus();
      await page.keyboard.press('Enter');
      await expect.poll(() => editorText(page)).toBe('Original Bob continues');
      await expect(page.locator('.sync-badge')).toContainText('Đã đồng bộ');
      await page.reload();
      await expect.poll(() => editorText(page)).toBe('Original Bob continues');
      await expect(page.locator('#draft-backups')).toBeHidden();
      await page.getByRole('button', { name: 'Công cụ khác' }).click();
      await page.getByRole('button', { name: /^Bản sao lưu/ }).click();
      await expect(page.getByRole('button', { name: 'Tải bản sao lưu 1 (.md)', exact: true })).toBeVisible();
      await expect(page.locator('.sync-badge')).toContainText('Đã đồng bộ');
      const retainedBackup = await downloadBackup(page);
      expect(retainedBackup).toEqual(backup);
      await page.getByRole('button', { name: /Bản sao lưu .*Thu gọn/ }).click();
      await expect(page.locator('#draft-backups')).toBeHidden();
      const serverCopy = new Y.Doc();
      try {
        Y.applyUpdate(serverCopy, (await history.persistence.load(name))!);
        expect(serverCopy.getXmlFragment('default').toString()).toBe(history.server.documents.get(name)!.getXmlFragment('default').toString());
        expect(serverCopy.getXmlFragment('default').toString()).not.toContain('offline Alice');
        expect(serverCopy.getXmlFragment('default').toString()).not.toContain('Live before restore');
      } finally { serverCopy.destroy(); }
    } finally { await bobContext.close(); }
  });
}

test('an unacknowledged online edit is kept separately at the restore boundary', async ({ history, page }) => {
  const name = `pending-restore-${Date.now()}`;
  await openDocument(page, name, 'Alice');
  await page.locator('.tiptap-editor').fill('Original');
  await expect.poll(async () => (await history.versions(name)).length).toBe(1);
  await expect(page.locator('.sync-badge')).toContainText('Đã đồng bộ');
  // Hold outgoing network writes while keeping the socket open and incoming close events intact.
  await page.evaluate(() => { WebSocket.prototype.send = () => {}; });
  await page.locator('.tiptap-editor').press('End');
  await page.keyboard.insertText(' pending online edit');
  await expect(page.locator('.sync-badge')).not.toContainText('Đã đồng bộ');
  expect((await history.restore(name, (await history.versions(name))[0].id)).ok).toBe(true);
  await expect(page.getByRole('heading', { name: 'Tài liệu đã được khôi phục' })).toBeVisible();
  const backup = await downloadBackup(page);
  expect(backup).toContain('pending online edit');
  const serverCopy = new Y.Doc();
  Y.applyUpdate(serverCopy, (await history.persistence.load(name))!);
  expect(serverCopy.getXmlFragment('default').toString()).not.toContain('pending online edit');
  serverCopy.destroy();
});

test('acknowledging an earlier edit does not mark a later unsent edit as synced or follow a restore', async ({ history, page }) => {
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
  await openDocument(page, name, 'Alice');
  await page.locator('.tiptap-editor').fill('Original');
  await expect.poll(async () => (await history.versions(name)).length).toBe(1);
  const original = (await history.versions(name))[0];
  await expect(page.locator('.sync-badge')).toContainText('Đã đồng bộ');
  holdIncoming = true;
  await page.locator('.tiptap-editor').press('End');
  await page.keyboard.insertText(' accepted first');
  await expect.poll(() => history.server.documents.get(name)?.getXmlFragment('default').toString())
    .toContain('Original accepted first');
  await expect.poll(() => incoming.length).toBeGreaterThan(0);
  holdOutgoing = true;
  await page.keyboard.insertText(' pending second');
  expect(heldOutgoing).toBeGreaterThan(0);
  holdIncoming = false;
  incoming.splice(0).forEach((deliver) => deliver());
  expect((await history.restore(name, original.id)).ok).toBe(true);
  await expect(page.getByRole('heading', { name: 'Tài liệu đã được khôi phục' })).toBeVisible();
  await expect(page.getByText('Đã đồng bộ', { exact: true })).toHaveCount(0);
  const backup = await downloadBackup(page);
  expect(backup).toContain('Original accepted first pending second');
});
