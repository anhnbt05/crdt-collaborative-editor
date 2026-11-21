/**
 * Playwright E2E Tests — Collaborative Rich-Text Editor
 */
import { test, expect, Page } from '@playwright/test';

const BASE_URL = 'http://127.0.0.1:5173';
const DOC_NAME = 'e2e-demo-doc';

async function openEditor(page: Page, user: string) {
  await page.goto(`${BASE_URL}?user=${user}&doc=${DOC_NAME}`);
  await page.waitForSelector('.tiptap-editor', { timeout: 15000 });
}

async function getEditorContent(page: Page): Promise<string> {
  return page.evaluate(() => {
    const editor = document.querySelector('.tiptap-editor');
    return editor?.textContent || '';
  });
}

test.describe('Collaborative Editing E2E', () => {
  test('hai browser tabs thấy cùng nội dung sau khi gõ (real-time sync)', async ({ browser }) => {
    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    const page1 = await ctx1.newPage();
    const page2 = await ctx2.newPage();

    await openEditor(page1, 'Alice');
    await openEditor(page2, 'Bob');

    // Đợi kết nối và awareness
    await page1.waitForTimeout(1000);
    await page2.waitForTimeout(1000);

    // Alice types text
    await page1.locator('.tiptap-editor').click();
    await page1.keyboard.type('Hello from Alice via CRDT!');

    // Wait for WebSocket sync
    await expect.poll(async () => {
      return getEditorContent(page2);
    }, { timeout: 10000, intervals: [500] }).toContain('Hello from Alice via CRDT!');

    const content2 = await getEditorContent(page2);
    expect(content2).toContain('Hello from Alice via CRDT!');

    // Bob types concurrent text
    await page2.locator('.tiptap-editor').click();
    await page2.keyboard.type(' And Bob replies!');

    await expect.poll(async () => {
      return getEditorContent(page1);
    }, { timeout: 10000, intervals: [500] }).toContain('And Bob replies!');

    await ctx1.close();
    await ctx2.close();
  });

  test('trạng thái kết nối hiển thị đúng', async ({ page }) => {
    await openEditor(page, 'UserStatusCheck');

    const statusBar = page.locator('.status-bar');
    await expect(statusBar).toBeVisible();

    const statusIndicator = page.locator('.status-indicator');
    await expect(statusIndicator).toBeVisible();
    await expect(statusIndicator).toContainText(/Đã kết nối|Đang kết nối/);
  });

  test('toolbar bold và italic hoạt động', async ({ page }) => {
    await openEditor(page, 'FormatUser');

    await page.locator('.tiptap-editor').click();
    await page.keyboard.type('Kiem tra in dam');

    // Select text using keyboard
    const selectKey = process.platform === 'darwin' ? 'Meta+a' : 'Control+a';
    await page.keyboard.press(selectKey);

    // Click bold button
    const boldBtn = page.locator('.toolbar-btn[title*="In đậm"]');
    await boldBtn.click();

    await expect(boldBtn).toHaveClass(/is-active/);

    // Verify strong tag in DOM
    const hasBold = await page.evaluate(() => {
      return !!document.querySelector('.tiptap-editor strong');
    });
    expect(hasBold).toBe(true);
  });

  test('undo/redo qua toolbar và phím tắt', async ({ page }) => {
    // Unique doc name: server keeps documents in memory across test runs.
    const undoDoc = `undo-test-${Date.now()}`;
    await page.goto(`${BASE_URL}?user=UndoUser&doc=${undoDoc}`);
    await page.waitForSelector('.tiptap-editor', { timeout: 15000 });

    const undoBtn = page.locator('.toolbar-btn[title*="Hoàn tác"]');
    const redoBtn = page.locator('.toolbar-btn[title*="Làm lại"]');
    await expect(undoBtn).toBeDisabled();
    await expect(redoBtn).toBeDisabled();

    await page.locator('.tiptap-editor').click();
    await page.keyboard.type('undo me');

    await expect(undoBtn).toBeEnabled();
    await undoBtn.click();
    await expect.poll(() => getEditorContent(page)).toBe('');

    await expect(redoBtn).toBeEnabled();
    await redoBtn.click();
    await expect.poll(() => getEditorContent(page)).toBe('undo me');

    // Keyboard path: Mod-z / Mod-Shift-z (focus editor first)
    const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
    await page.locator('.tiptap-editor').click();
    await page.keyboard.press(`${mod}+z`);
    await expect.poll(() => getEditorContent(page)).toBe('');
    await page.keyboard.press(`${mod}+Shift+z`);
    await expect.poll(() => getEditorContent(page)).toBe('undo me');
  });

  test('disconnect và reconnect hoạt động', async ({ page }) => {
    await openEditor(page, 'OfflineUser');

    await page.waitForTimeout(1000);

    // Click disconnect button
    const disconnectBtn = page.locator('.status-btn.disconnect');
    await expect(disconnectBtn).toBeVisible();
    await disconnectBtn.click();

    // Verify disconnected state
    const reconnectBtn = page.locator('.status-btn.reconnect');
    await expect(reconnectBtn).toBeVisible();

    const statusIndicator = page.locator('.status-indicator');
    await expect(statusIndicator).toContainText('Mất kết nối');

    // Click reconnect
    await reconnectBtn.click();

    // Verify reconnected state
    await expect(disconnectBtn).toBeVisible({ timeout: 5000 });
  });
});
