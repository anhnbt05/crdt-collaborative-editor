import { test, expect } from '@playwright/test';

for (const width of [320, 375, 768, 1440]) {
  test('welcome creates a named document at ' + width + 'px without joining a default room', async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    let connections = 0;
    page.on('websocket', (socket) => {
      if (new URL(socket.url()).pathname === '/collaboration') connections += 1;
    });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Ý tưởng của bạn.');
    await expect(page.locator('.tiptap-editor')).toHaveCount(0);
    expect(connections).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const create = page.getByRole('button', { name: 'Tạo tài liệu', exact: true });
    await expect(create).toBeDisabled();
    const title = 'Kế hoạch & ý tưởng của nhóm';
    await page.getByRole('textbox', { name: 'Tên tài liệu mới' }).fill(title);
    await create.click();
    await expect(page.locator('.tiptap-editor')).toBeVisible();
    await expect(page.locator('.doc-switcher-trigger')).toHaveText(title);
    await expect(page).toHaveTitle(title + ' - SyncWrite');
    expect(new URL(page.url()).searchParams.get('doc')).toMatch(/^[0-9a-f-]{36}$/);
    expect(new URL(page.url()).searchParams.has('user')).toBe(false);
    await expect(page.getByRole('button', { name: 'Sao chép liên kết cộng tác', exact: true })).toBeVisible();
    await expect(page.locator('.local-save-status')).toHaveText('Đã lưu trên thiết bị');
    if (width <= 640) {
      expect(await page.locator('.status-bar').evaluate((element) => element.getBoundingClientRect().height)).toBeLessThanOrEqual(56);
      expect(await page.locator('.toolbar-row-blocks').evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    }
  });
}

test('short mobile landing keeps the create action above the fold', async ({ page }) => {
  for (const height of [568, 480]) {
    await page.setViewportSize({ width: 320, height });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator('.welcome-features')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Tạo tài liệu', exact: true })).toBeInViewport();
    await expect(page.locator('.theme-trigger-icon')).toBeVisible();
  }
});

test('named documents have unique links and remain accessible through sharing and browser history', async ({ page, context }) => {
  await page.goto('/');
  await page.getByRole('textbox', { name: 'Tên tài liệu mới' }).fill('Cùng tên');
  await page.getByRole('button', { name: 'Tạo tài liệu', exact: true }).click();
  await page.locator('.tiptap-editor').fill('Nội dung được giữ lại');
  await expect(page.locator('.local-save-status')).toHaveText('Đã lưu trên thiết bị');
  const first = page.url();
  await page.getByRole('button', { name: 'Trang bắt đầu SyncWrite', exact: true }).click();
  await page.getByRole('textbox', { name: 'Tên tài liệu mới' }).fill('Cùng tên');
  await page.getByRole('button', { name: 'Tạo tài liệu', exact: true }).click();
  await expect(page.locator('.tiptap-editor')).toHaveText('');
  const second = page.url();
  expect(new URL(first).searchParams.get('doc')).not.toBe(new URL(second).searchParams.get('doc'));
  await page.goBack();
  await expect(page.locator('.welcome')).toBeVisible();
  await page.goBack();
  await expect(page.locator('.tiptap-editor')).toHaveText('Nội dung được giữ lại');
  await page.goForward();
  await page.goForward();
  await expect(page.locator('.tiptap-editor')).toHaveText('');
  const peer = await context.newPage();
  await peer.goto(first);
  await expect(peer.locator('.doc-switcher-trigger')).toHaveText('Cùng tên');
  await expect(peer.locator('.tiptap-editor')).toHaveText('Nội dung được giữ lại');
  await peer.reload();
  await expect(peer.locator('.tiptap-editor')).toHaveText('Nội dung được giữ lại');
});

test('opening a previously unused ID starts an editable document that another browser can reopen', async ({ page, browser }) => {
  const id = 'new-' + crypto.randomUUID();
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Mở tài liệu', exact: true }).click();
  const input = page.getByRole('textbox', { name: 'Liên kết hoặc mã tài liệu' });
  await input.fill(id);
  await input.press('Enter');
  const editor = page.locator('.tiptap-editor');
  await expect(editor).toBeEditable();
  await expect(editor).toHaveText('');
  await editor.fill('Nội dung đầu tiên');
  await expect(page.locator('.sync-badge')).toHaveText('Đã đồng bộ');

  const peer = await browser.newPage();
  try {
    peer.on('pageerror', error => errors.push(error.message));
    await peer.goto('/?doc=' + id);
    // While the author is present, the peer also renders a cursor label inside the editor.
    await expect(peer.locator('.tiptap-editor')).toContainText('Nội dung đầu tiên');
  } finally {
    await peer.close();
  }
  await page.reload();
  await expect(editor).toHaveText('Nội dung đầu tiên');
  expect(errors).toEqual([]);
});

test('opening accepts legacy names and collaboration links and reports invalid links inline', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Mở tài liệu', exact: true }).click();
  const input = page.getByRole('textbox', { name: 'Liên kết hoặc mã tài liệu' });
  await expect(input).toBeFocused();
  await input.fill('https://other.example/?doc=test');
  await input.press('Enter');
  await expect(page.getByRole('alert')).toContainText('SyncWrite này');
  await expect(page.locator('.welcome')).toBeVisible();
  await input.fill(new URL('/?doc=legacy-welcome-' + Date.now() + '&user=SomeoneElse', page.url()).href);
  await input.press('Enter');
  await expect(page.locator('.tiptap-editor')).toBeVisible();
  await expect(page.locator('.user-pill')).not.toHaveText('SomeoneElse');
  await page.locator('.doc-switcher-trigger').click();
  await page.getByRole('textbox', { name: 'Liên kết hoặc mã tài liệu' }).fill('default-doc');
  await page.getByRole('button', { name: 'Mở tài liệu', exact: true }).click();
  await expect(page.locator('.doc-switcher-trigger')).toHaveText('default-doc');
  await expect(page.locator('.tiptap-editor')).toBeVisible();
});

test('mobile alignment picker supports selection, keyboard navigation and short viewports', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/?doc=mobile-alignment-' + Date.now());
  await page.locator('.tiptap-editor').fill('Đoạn văn cần căn lề');
  const trigger = page.getByRole('button', { name: 'Chọn căn lề đoạn văn', exact: true });
  await trigger.click();
  await page.getByRole('option', { name: 'Căn giữa', exact: true }).click();
  await expect(page.locator('.tiptap-editor p')).toHaveCSS('text-align', 'center');
  await expect(trigger).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('option', { selected: true })).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await expect(page.locator('.tiptap-editor p')).toHaveCSS('text-align', 'justify');
  await page.setViewportSize({ width: 320, height: 240 });
  await trigger.click();
  const picker = page.locator('.alignment-popover');
  await expect(picker).toBeVisible();
  await expect.poll(() => picker.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    return bounds.left >= 0 && bounds.right <= innerWidth && bounds.bottom <= innerHeight;
  })).toBe(true);
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
});

test('long names remain readable in the document menu and a saved draft opens offline from welcome', async ({ page, context }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const title = 'Tên tài liệu rất dài với tiếng Việt & emoji 👩‍💻 '.repeat(2).slice(0, 80);
  await page.goto('/');
  await page.getByRole('textbox', { name: 'Tên tài liệu mới' }).fill(title);
  await page.getByRole('button', { name: 'Tạo tài liệu', exact: true }).click();
  await page.locator('.tiptap-editor').fill('Bản nháp dùng lại khi ngoại tuyến');
  await expect(page.locator('.local-save-status')).toHaveText('Đã lưu trên thiết bị');
  await expect(page.locator('.sync-badge')).toHaveText('Đã đồng bộ');
  const url = page.url();
  await page.locator('.doc-switcher-trigger').click();
  await expect(page.locator('.document-current-title')).toHaveText(title.trim());
  expect(await page.locator('.document-current-title').evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await page.getByRole('button', { name: 'Về trang bắt đầu', exact: true }).click();
  await context.setOffline(true);
  await expect(page.getByRole('status')).toContainText('Bạn đang ngoại tuyến');
  await page.getByRole('button', { name: 'Mở tài liệu', exact: true }).click();
  await page.getByRole('textbox', { name: 'Liên kết hoặc mã tài liệu' }).fill(url);
  await page.getByRole('button', { name: 'Mở tài liệu', exact: true }).click();
  await expect(page.locator('.tiptap-editor')).toHaveText('Bản nháp dùng lại khi ngoại tuyến');
  await expect(page.locator('.doc-switcher-trigger')).toHaveText(title.trim());
  await expect(page.locator('.status-indicator')).toContainText('Mất mạng');
});
