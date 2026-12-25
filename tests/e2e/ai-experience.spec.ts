import { expect, test } from '@playwright/test';

const session = {
  mode: 'local', document_tools: false, model_configured: true,
  history_store: 'memory', history_ttl_seconds: 86400,
};

for (const scenario of [
  { name: 'mobile', width: 320, height: 680, theme: 'light' },
  { name: 'dark-desktop', width: 1280, height: 800, theme: 'dracula' },
]) {
  test(`composer stays usable and grows within its limit on ${scenario.name}`, async ({ page }) => {
    let sent = 0;
    await page.setViewportSize(scenario);
    await page.route('**/ai-api/v1/**', route => {
      if (route.request().url().endsWith('/session')) return route.fulfill({ json: session });
      if (route.request().url().endsWith('/messages')) {
        sent++;
        return route.fulfill({ contentType: 'text/event-stream', body:
          'event: done\ndata: {"text":"A compact reply.","status":"completed","message_code":null}\n\n' });
      }
      return route.fulfill({ json: { id: 'appearance', messages: [] } });
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Mở trợ lý', exact: true }).click();
    await page.evaluate(theme => document.documentElement.dataset.theme = theme, scenario.theme);
    const composer = page.getByRole('textbox', { name: 'Nhắn tin cho trợ lý' });
    await expect(composer).toBeEnabled();
    await expect(page.locator('.ai-empty-icon')).toBeInViewport({ ratio: 1 });
    const initialHeight = (await composer.boundingBox())!.height;
    await composer.fill('An editable line\n'.repeat(12));
    await expect.poll(async () => (await composer.boundingBox())!.height).toBeGreaterThan(initialHeight);
    expect((await composer.boundingBox())!.height).toBeLessThanOrEqual(128);
    await composer.press('Shift+Enter');
    expect(sent).toBe(0);
    for (const name of ['Đính kèm ảnh', 'Chèn bảng vào tin nhắn', 'Gửi']) {
      await expect(page.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 1 });
    }
    const panel = page.locator('.ai-panel');
    expect(await panel.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    await composer.press('Enter');
    await expect(page.getByText('A compact reply.', { exact: true })).toBeVisible();
    await expect(composer).toHaveValue('');
    expect(sent).toBe(1);
    await page.screenshot({ path: test.info().outputPath(`assistant-${scenario.name}.png`) });
  });
}

test('typing continues in the composer when the document editor finishes loading', async ({ page }) => {
  let openEditor!: () => void;
  const held = new Promise<void>(resolve => { openEditor = resolve; });
  await page.route('**/features/editor/components/Editor.tsx*', async route => {
    await held;
    await route.continue();
  });
  await page.route('**/ai-api/v1/**', route => route.fulfill({
    json: route.request().url().endsWith('/session') ? session : { id: 'typing', messages: [] },
  }));
  await page.goto(`/?doc=${crypto.randomUUID()}`, { waitUntil: 'commit' });
  await page.getByRole('button', { name: 'Mở trợ lý', exact: true }).click();
  const composer = page.getByRole('textbox', { name: 'Nhắn tin cho trợ lý' });
  await composer.pressSequentially('Tóm tắt giúp mình');
  await composer.press('Home');
  openEditor();
  await expect(page.locator('.ProseMirror')).toBeVisible();
  await expect(composer).toBeFocused();
  await page.keyboard.type('Hãy ');
  await expect(composer).toHaveValue('Hãy Tóm tắt giúp mình');
});

declare global {
  interface Window {
    aiTestReply: { append: (text: string) => void; finish: () => void };
  }
}

test('streaming respects a reader scrolling up and resumes following after jumping down', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    const originalFetch = window.fetch.bind(window);
    window.fetch = async (...args) => {
      const input = args[0];
      const url = input instanceof Request ? input.url : String(input);
      if (!url.endsWith('/messages')) return originalFetch(...args);
      let answer = '';
      const encoder = new TextEncoder();
      const body = new ReadableStream({
        start(controller) {
          const emit = (event: string, data: object) => {
            controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
          };
          window.aiTestReply = {
            append(text) { answer += text; emit('delta', { text }); },
            finish() {
              emit('done', { text: answer, status: 'completed', message_code: null });
              controller.close();
            },
          };
          emit('start', { conversation_id: 'reading' });
        },
      });
      return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });
    };
  });
  await page.route('**/ai-api/v1/**', route => route.fulfill({ json:
    route.request().url().endsWith('/session') ? session : {
      id: 'reading', messages: Array.from({ length: 20 }, (_, index) => ({
        role: index % 2 ? 'assistant' : 'user',
        content: `Earlier message ${index}. ` + 'A paragraph to read. '.repeat(25),
      })),
    },
  }));
  await page.goto('/');
  await page.getByRole('button', { name: 'Mở trợ lý', exact: true }).click();
  const composer = page.getByRole('textbox', { name: 'Nhắn tin cho trợ lý' });
  await expect(composer).toBeEnabled();
  await composer.fill('Continue writing');
  await page.getByRole('button', { name: 'Gửi', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Đang soạn câu trả lời…' })).toBeVisible();
  await page.evaluate(() => window.aiTestReply.append('The first part. '));
  const viewport = page.locator('.ai-messages');
  const distanceFromBottom = () => viewport.evaluate(element =>
    element.scrollHeight - element.scrollTop - element.clientHeight);
  await expect.poll(distanceFromBottom).toBeLessThan(2);
  await composer.fill('A longer draft\n'.repeat(8));
  await expect.poll(distanceFromBottom).toBeLessThan(2);
  await composer.fill('');
  await viewport.evaluate(element => { element.scrollTop = 0; });
  const latest = page.getByRole('button', { name: 'Xuống tin nhắn mới nhất', exact: true });
  await expect(latest).toBeVisible();
  await page.evaluate(() => window.aiTestReply.append('Additional text. '.repeat(80)));
  await expect(page.locator('.ai-message--assistant').last()).toContainText('Additional text.');
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect(await viewport.evaluate(element => element.scrollTop)).toBe(0);
  await latest.click();
  await expect.poll(distanceFromBottom).toBeLessThan(2);
  await page.evaluate(() => window.aiTestReply.append('The ending. '.repeat(40)));
  await expect(page.locator('.ai-message--assistant').last()).toContainText('The ending.');
  await expect.poll(distanceFromBottom).toBeLessThan(2);
  await page.evaluate(() => window.aiTestReply.finish());
  await expect(page.getByRole('button', { name: 'Dừng trả lời', exact: true })).toHaveCount(0);
});
