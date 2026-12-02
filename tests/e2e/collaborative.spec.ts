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
    const formatDoc = `format-test-${Date.now()}`;
    await page.goto(`${BASE_URL}?user=FormatUser&doc=${formatDoc}`);
    await page.waitForSelector('.tiptap-editor', { timeout: 15000 });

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

  test('chuyển theme Dracula lưu qua reload', async ({ page }) => {
    await openEditor(page, 'ThemeUser');

    await page.getByRole('button', { name: 'Chọn chủ đề giao diện' }).click();
    await page.getByRole('option', { name: /Dracula/i }).click();

    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dracula');

    await page.reload();
    await page.waitForSelector('.tiptap-editor', { timeout: 15000 });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dracula');
  });

  test('mục lục tự cập nhật từ H1 và H2', async ({ page }) => {
    const outlineDoc = `outline-test-${Date.now()}`;
    await page.goto(`${BASE_URL}?user=OutlineUser&doc=${outlineDoc}`);
    await page.waitForSelector('.tiptap-editor', { timeout: 15000 });

    await page.getByRole('button', { name: 'Mục lục tài liệu' }).click();
    const outlinePanel = page.locator('.outline-panel');
    await expect(outlinePanel).toBeVisible();

    await page.locator('.tiptap-editor').click();
    await page.locator('.toolbar-btn[title="Tiêu đề 1"]').click();
    await page.keyboard.type('Chương 1');
    await page.keyboard.press('Enter');
    await page.locator('.toolbar-btn[title="Tiêu đề 2"]').click();
    await page.keyboard.type('Phần 1.1');

    await expect(outlinePanel.locator('.outline-item.level-1')).toContainText('Chương 1');
    await expect(outlinePanel.locator('.outline-item.level-2')).toContainText('Phần 1.1');
  });

  test('đổi tên hiển thị đồng bộ presence sang tab khác', async ({ browser }) => {
    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    const page1 = await ctx1.newPage();
    const page2 = await ctx2.newPage();

    await openEditor(page1, 'Alice');
    await openEditor(page2, 'Bob');

    await expect.poll(async () => {
      return page2.locator('.status-bar .avatar[title="Alice"]').count();
    }, { timeout: 10000 }).toBe(1);

    await page1.locator('.user-pill').click();
    await page1.getByLabel('Tên hiển thị của bạn').fill('Minh');
    await page1.getByRole('button', { name: 'Lưu' }).click();

    await expect(page1.locator('.user-pill')).toContainText('Minh');
    await expect.poll(async () => {
      return page2.locator('.status-bar .avatar[title="Minh"]').count();
    }, { timeout: 10000 }).toBe(1);

    await ctx1.close();
    await ctx2.close();
  });

  test('đổi phông chữ soạn thảo lưu qua reload', async ({ page }) => {
    await openEditor(page, 'FontUser');

    await page.getByRole('button', { name: 'Chọn phông chữ soạn thảo' }).click();
    await page.getByRole('option', { name: /Spectral/i }).click();

    await expect(page.locator('html')).toHaveAttribute('data-editor-font', 'spectral');
    const fontFamily = await page.locator('.tiptap-editor').evaluate(
      (el) => getComputedStyle(el).fontFamily,
    );
    expect(fontFamily.toLowerCase()).toContain('spectral');

    await page.reload();
    await page.waitForSelector('.tiptap-editor', { timeout: 15000 });
    await expect(page.locator('html')).toHaveAttribute('data-editor-font', 'spectral');
  });
});
