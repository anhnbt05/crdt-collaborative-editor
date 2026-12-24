import { expect, test } from '@playwright/test';

for (const [code, label] of [
  ['agent_busy', 'Hàng chờ'],
  ['gemini_rate_limited', 'Google'],
]) {
  test(`${code} explains the actual source of pressure and permits a follow-up`, async ({ page }) => {
    let sent = 0;
    await page.route('**/ai-api/v1/**', route => {
      const url = route.request().url();
      if (url.endsWith('/session')) return route.fulfill({ json: {
        mode: 'local', document_tools: false, model_configured: true,
        history_store: 'memory', history_ttl_seconds: 86400,
      } });
      if (url.endsWith('/messages')) {
        sent++;
        const frame = sent === 1
          ? `event: error\ndata: ${JSON.stringify({ error: code, retry_after_seconds: 2 })}\n\n`
          : 'event: done\ndata: {"text":"Ready again","status":"completed"}\n\n';
        return route.fulfill({ contentType: 'text/event-stream', body:
          'event: start\ndata: {"conversation_id":"current","context_limited":false}\n\n' + frame,
        });
      }
      return route.fulfill({ json: { id: 'current', messages: [], context_limited: false } });
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Mở trợ lý', exact: true }).click();
    const composer = page.getByRole('textbox', { name: 'Nhắn tin cho trợ lý' });
    await expect(composer).toBeEnabled();
    await composer.fill('Synthetic question');
    await page.getByRole('button', { name: 'Gửi', exact: true }).click();
    const alert = page.locator('.ai-error').filter({ hasText: label });
    await expect(alert).toBeVisible();
    await expect(alert).not.toContainText('Bạn gửi quá nhanh');
    await expect(page.getByRole('complementary', { name: 'Ngữ cảnh hội thoại' })).toHaveCount(0);
    await expect(composer).toBeEnabled();
    await composer.fill('Follow-up question');
    await page.getByRole('button', { name: 'Gửi', exact: true }).click();
    await expect(page.locator('.ai-message--assistant').last()).toContainText('Ready again');
    expect(sent).toBe(2);
  });
}
