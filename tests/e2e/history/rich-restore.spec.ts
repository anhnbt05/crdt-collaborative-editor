import { expect, type Page } from '@playwright/test';
import { downloadBackup, openDocument, openHistoryPanel, selectHistoryVersion } from '../helpers/history';
import { pasteImage } from '../helpers/pasteImage';
import { test } from './fixture';

async function insertContent(page: Page) {
  const editor = page.locator('.tiptap-editor');
  await pasteImage(page);
  const image = editor.locator('img');
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1);
  await editor.locator('.image-resize').press('ArrowRight');
  await expect(image).toHaveAttribute('width', '33');
  await image.click();
  await page.getByRole('button', { name: 'Căn giữa', exact: true }).click();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('End');
  await page.getByRole('button', { name: 'Chèn bảng' }).click();
  await editor.locator('td').first().click();
  await page.keyboard.insertText('Bản cũ có dấu');
}

async function expectOriginal(page: Page) {
  const editor = page.locator('.tiptap-editor');
  await expect(editor.locator('th')).toHaveCount(3);
  await expect(editor.locator('td').first()).toHaveText('Bản cũ có dấu');
  await expect(editor.locator('.document-image')).toHaveAttribute('data-align', 'center');
  await expect(editor.locator('img')).toHaveAttribute('width', '33');
  await expect.poll(() => editor.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1);
  await expect(editor).not.toContainText('Ngoại tuyến');
  await expect(page.locator('.sync-badge')).toHaveText('Đã đồng bộ');
}

test('restores an aligned image and table while keeping a second device’s unsent edits in Markdown', async ({
  page, browser, history,
}) => {
  const doc = crypto.randomUUID();
  await openDocument(page, doc);
  await insertContent(page);
  await expect.poll(async () => {
    const [latest] = await history.versions(doc);
    return latest && (await history.preview(doc, latest.id)).html;
  }).toContain('Bản cũ có dấu');
  const [original] = await history.versions(doc);

  const editor = page.locator('.tiptap-editor');
  await page.getByRole('button', { name: 'Chỉnh sửa bảng' }).click();
  await page.getByRole('button', { name: 'Xóa cột' }).click();
  await editor.locator('img').click();
  await page.getByRole('button', { name: 'Căn phải', exact: true }).click();
  await editor.locator('td').first().click();
  await page.keyboard.insertText('Bản mới');

  const device = await browser.newContext();
  try {
    await history.attach(device);
    const peer = await device.newPage();
    await peer.goto(page.url());
    await expect(peer.locator('.tiptap-editor th')).toHaveCount(2);
    await expect(peer.locator('.document-image')).toHaveAttribute('data-align', 'right');
    await expect(peer.locator('.sync-badge')).toHaveText('Đã đồng bộ');
    await peer.locator('.status-btn.disconnect').click();
    await peer.locator('.tiptap-editor td').last().click();
    await peer.keyboard.insertText('Ngoại tuyến');
    await expect(peer.locator('.local-save-status')).toHaveText('Đã lưu trên thiết bị');

    const panel = await openHistoryPanel(page);
    await selectHistoryVersion(panel, original.id);
    await panel.getByRole('button', { name: 'Xem toàn trang' }).click();
    const modal = page.locator('.history-modal');
    const preview = modal.frameLocator('iframe');
    await expect(preview.locator('td').first()).toHaveText('Bản cũ có dấu');
    await expect(preview.locator('img')).toHaveAttribute('data-align', 'center');
    await modal.getByRole('button', { name: 'Khôi phục phiên bản này' }).click();
    await modal.getByRole('button', { name: 'Xác nhận khôi phục' }).click();
    await expectOriginal(page);
    await page.reload();
    await expectOriginal(page);

    await peer.locator('.status-btn.reconnect').click();
    await peer.getByRole('button', { name: 'Mở bản trên máy chủ' }).click();
    await expectOriginal(peer);
    await peer.reload();
    await expectOriginal(peer);
    await expect(peer.locator('#draft-backups')).toBeHidden();
    await peer.getByRole('button', { name: 'Bản sao lưu (1)', exact: true }).click();
    const markdown = await downloadBackup(peer);
    expect(markdown).toContain('/api/images/');
    expect(markdown).toContain('| Bản mới |  |');
    expect(markdown).toContain('|  | Ngoại tuyến |');
    expect(markdown).not.toContain('Bản cũ có dấu');
    await expectOriginal(page);
  } finally {
    await device.close();
  }
});
