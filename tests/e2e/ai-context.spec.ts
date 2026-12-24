import { expect, test } from '@playwright/test';

const session = {
  mode: 'local', document_tools: false, model_configured: true,
  history_store: 'memory', history_ttl_seconds: 86400,
};

for (const code of ['model_call_limit', 'tool_call_limit', 'tool_loop_detected']) {
  test(`processing stop ${code} keeps the conversation usable without a history limit`, async ({ page }) => {
    let sent = 0;
    await page.route('**/ai-api/v1/**', route => {
      const request = route.request();
      if (request.url().endsWith('/session')) return route.fulfill({ json: session });
      if (request.url().endsWith('/messages')) {
        sent++;
        const result = sent === 1
          ? { text: '', status: 'limit_reached', message_code: code }
          : { text: 'Follow-up answer', status: 'completed' };
        return route.fulfill({ contentType: 'text/event-stream', body:
          'event: start\ndata: {"conversation_id":"current","context_limited":false}\n\n'
          + `event: done\ndata: ${JSON.stringify(result)}\n\n`,
        });
      }
      return route.fulfill({ json: { id: 'current', messages: [], context_limited: false } });
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Mở trợ lý', exact: true }).click();
    const composer = page.getByRole('textbox', { name: 'Nhắn tin cho trợ lý' });
    await expect(composer).toBeEnabled();
    await composer.fill('First question');
    await page.getByRole('button', { name: 'Gửi', exact: true }).click();
    await expect(page.locator('.ai-message--assistant')).toContainText('Chưa có thay đổi', { ignoreCase: true });
    await expect(page.getByRole('complementary', { name: 'Ngữ cảnh hội thoại' })).toHaveCount(0);
    await expect(composer).toBeEnabled();
    await composer.fill('Follow-up');
    await page.getByRole('button', { name: 'Gửi', exact: true }).click();
    await expect(page.locator('.ai-message--assistant').last()).toContainText('Follow-up answer');
    expect(sent).toBe(2);
  });
}

test('long conversation can continue or reset after explicit confirmation', async ({ page }) => {
  let deleted = 0;
  let created = 0;
  const warning = page.getByRole('complementary', { name: 'Ngữ cảnh hội thoại' });
  await page.route('**/ai-api/v1/**', route => {
    const request = route.request();
    if (request.url().endsWith('/session')) return route.fulfill({ json: session });
    if (request.method() === 'DELETE') {
      deleted++;
      return route.fulfill({ json: { deleted: true } });
    }
    if (request.method() === 'POST') created++;
    return route.fulfill({ json: {
      id: deleted ? 'new' : 'original',
      messages: deleted ? [] : [{ role: 'assistant', content: 'Previous answer' }],
      context_limited: !deleted,
    } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Mở trợ lý', exact: true }).click();
  await expect(warning).toBeVisible();
  await warning.getByRole('button', { name: 'Tiếp tục hội thoại', exact: true }).click();
  await expect(warning).toHaveCount(0);
  await expect(page.getByText('Previous answer', { exact: true })).toBeVisible();
  expect(deleted).toBe(0);
  expect(created).toBe(1);

  await page.reload();
  await page.getByRole('button', { name: 'Mở trợ lý', exact: true }).click();
  await expect(warning).toBeVisible();
  const composer = page.getByRole('textbox', { name: 'Nhắn tin cho trợ lý' });
  await composer.fill('Draft belonging to the old conversation');
  await warning.getByRole('button', { name: 'Bắt đầu hội thoại mới', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Bắt đầu hội thoại mới?', exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Hủy', exact: true })).toBeFocused();
  expect(deleted).toBe(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(warning.getByRole('button', { name: 'Bắt đầu hội thoại mới', exact: true })).toBeFocused();
  await expect(page.getByRole('dialog', { name: 'Trợ lý soạn thảo', exact: true })).toBeVisible();
  await expect(composer).toHaveValue('Draft belonging to the old conversation');
  await warning.getByRole('button', { name: 'Bắt đầu hội thoại mới', exact: true }).click();
  await dialog.getByRole('button', { name: 'Xóa và bắt đầu mới', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(warning).toHaveCount(0);
  await expect(page.getByText('Previous answer', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Bạn muốn viết gì?', { exact: true })).toBeVisible();
  await expect(composer).toHaveValue('');
  expect(deleted).toBe(1);
  expect(created).toBe(2);
  expect(await page.evaluate(() => localStorage.getItem('syncwrite:ai:conversation'))).toBe('new');
});

test('clear button does not delete until confirmed, and cancellation keeps the draft', async ({ page }) => {
  let deleted = false;
  await page.route('**/ai-api/v1/**', route => {
    if (route.request().method() === 'DELETE') deleted = true;
    return route.fulfill({ json: route.request().url().endsWith('/session')
      ? session : { id: 'current', messages: [], context_limited: false } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Mở trợ lý', exact: true }).click();
  const composer = page.getByRole('textbox', { name: 'Nhắn tin cho trợ lý' });
  await expect(composer).toBeEnabled();
  await composer.fill('Unsent draft');
  const clear = page.getByRole('button', { name: 'Xóa hội thoại', exact: true });
  await clear.click();
  const dialog = page.getByRole('dialog', { name: 'Bắt đầu hội thoại mới?', exact: true });
  await expect(dialog).toContainText('không thể mở lại');
  await dialog.getByRole('button', { name: 'Hủy', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(composer).toHaveValue('Unsent draft');
  await expect(clear).toBeFocused();
  expect(deleted).toBe(false);
});

test('server streaming metadata triggers the notice without client-side message counting', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 680 });
  await page.route('**/ai-api/v1/**', route => {
    if (route.request().url().endsWith('/session')) return route.fulfill({ json: session });
    if (route.request().url().endsWith('/messages')) return route.fulfill({
      contentType: 'text/event-stream', body:
        'event: start\ndata: {"conversation_id":"current","context_limited":true}\n\n'
        + 'event: done\ndata: {"text":"Answer","status":"completed","message_code":null,"context_limited":true}\n\n',
    });
    return route.fulfill({ json: { id: 'current', messages: [], context_limited: false } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Mở trợ lý', exact: true }).click();
  const composer = page.getByRole('textbox', { name: 'Nhắn tin cho trợ lý' });
  await expect(composer).toBeEnabled();
  await expect(page.getByRole('complementary', { name: 'Ngữ cảnh hội thoại' })).toHaveCount(0);
  await composer.fill('Question');
  await page.getByRole('button', { name: 'Gửi', exact: true }).click();
  const warning = page.getByRole('complementary', { name: 'Ngữ cảnh hội thoại' });
  await expect(warning).toBeVisible();
  await expect(warning.getByRole('button', { name: 'Tiếp tục hội thoại', exact: true })).toBeEnabled();
  await page.screenshot({ path: test.info().outputPath('context-notice-mobile.png') });
});
