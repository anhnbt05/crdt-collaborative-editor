import { expect, test } from '@playwright/test';

const localSession = {
  mode: 'local', document_tools: false, model_configured: true,
  history_store: 'memory', history_ttl_seconds: 86400,
};

for (const viewport of [{ width: 1280, height: 800 }, { width: 320, height: 680 }]) {
  test(`assistant stays above the editor footer at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.route('**/ai-api/v1/**', route => route.fulfill({ json:
      route.request().url().endsWith('/session') ? localSession : { id: 'layout', messages: [] },
    }));
    await page.goto(`/?doc=assistant-layout-${viewport.width}-${crypto.randomUUID()}`);
    const footer = page.locator('footer.status-bar');
    const launcher = page.getByRole('button', { name: 'Mở trợ lý', exact: true });
    await expect(footer).toBeVisible();
    await expect(launcher).toBeVisible();
    const assertAboveFooter = async () => {
      const footerBox = (await footer.boundingBox())!;
      const launcherBox = (await page.locator('.ai-launcher').boundingBox())!;
      expect(launcherBox.width).toBe(viewport.width <= 480 ? 44 : 48);
      expect(launcherBox.y + launcherBox.height).toBeLessThanOrEqual(footerBox.y - 10);
      if (await page.locator('.ai-panel').count()) {
        const panelBox = (await page.locator('.ai-panel').boundingBox())!;
        expect(panelBox.y).toBeGreaterThanOrEqual(0);
        expect(panelBox.y + panelBox.height).toBeLessThan(launcherBox.y);
        expect(panelBox.x + panelBox.width).toBeLessThanOrEqual(viewport.width);
      }
    };
    await assertAboveFooter();
    await launcher.click();
    await expect(page.getByRole('textbox', { name: 'Nhắn tin cho trợ lý' })).toBeEnabled();
    await assertAboveFooter();
    await page.screenshot({ path: test.info().outputPath(`assistant-editor-${viewport.width}.png`) });
    await page.getByRole('button', { name: 'Đóng trợ lý', exact: true }).click();
    await footer.getByRole('button').first().click();
    await assertAboveFooter();
  });
}

for (const viewport of [{ width: 600, height: 400 }, { width: 1280, height: 800 }]) {
  test(`history controls remain clickable with the assistant at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.route('**/ai-api/v1/**', route => route.fulfill({ json:
      route.request().url().endsWith('/session') ? localSession : { id: 'drawer', messages: [] },
    }));
    await page.goto(`/?doc=assistant-drawer-${crypto.randomUUID()}`);
    await page.locator('.tiptap-editor').fill('Document for checking history controls.');
    for (const expanded of [false, true]) {
      if (expanded) {
        await page.getByRole('button', { name: 'Mở trợ lý', exact: true }).click();
        await expect(page.getByRole('textbox', { name: 'Nhắn tin cho trợ lý' })).toBeEnabled();
      }
      const more = page.getByRole('button', { name: 'Công cụ khác', exact: true });
      if (await more.isVisible()) await more.click();
      await page.getByRole('button', { name: 'Lịch sử phiên bản', exact: true }).click();
      const history = page.locator('.history-panel');
      await history.locator('.history-version').first().click();
      if (!expanded) {
        await history.getByRole('button', { name: 'Đặt tên và ghim', exact: true }).click();
        const metadata = page.getByRole('dialog', { name: 'Thông tin phiên bản', exact: true });
        await metadata.getByRole('textbox', { name: 'Tên phiên bản' }).fill('Đ'.repeat(80));
        await metadata.getByRole('button', { name: 'Lưu tên phiên bản', exact: true }).click();
        await expect(metadata.getByRole('status')).toContainText('Đã lưu tên');
        await metadata.getByRole('button', { name: 'Đóng thông tin phiên bản', exact: true }).click();
      }
      await history.getByRole('button', { name: 'Xem toàn trang', exact: true }).click({ timeout: 5000 });
      await expect(page.getByRole('dialog', { name: /Bản xem trước/ })).toBeVisible();
      await page.getByRole('button', { name: 'Đóng xem trước', exact: true }).click();
      await history.getByRole('button', { name: 'Đóng lịch sử', exact: true }).click();
    }
  });
}

test('assistant streams a reply, restores history and clears its temporary conversation', async ({ page }) => {
  let messages: Array<{ role: 'user' | 'assistant'; content: string }> = [];
  let messageRequest: Record<string, unknown> | null = null;
  await page.route('**/ai-api/v1/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/session')) return route.fulfill({ json: localSession });
    if (path.endsWith('/messages')) {
      messageRequest = request.postDataJSON() as Record<string, unknown>;
      messages = [{ role: 'user', content: String(messageRequest.content) }, { role: 'assistant', content: 'Hello from the streaming assistant.' }];
      return route.fulfill({ contentType: 'text/event-stream', body:
        'event: start\ndata: {"conversation_id":"test-conversation"}\n\n'
        + 'event: delta\ndata: {"text":"Hello from the "}\n\n'
        + 'event: delta\ndata: {"text":"streaming assistant."}\n\n'
        + 'event: done\ndata: {"text":"Hello from the streaming assistant.","status":"completed","message_code":null}\n\n' });
    }
    if (request.method() === 'DELETE') { messages = []; return route.fulfill({ json: { deleted: true } }); }
    return route.fulfill({ json: { id: 'test-conversation', messages } });
  });
  await page.goto('/');
  const originalUrl = page.url();
  const launcher = page.getByRole('button', { name: 'Mở trợ lý', exact: true });
  await expect(launcher).toHaveCSS('cursor', 'pointer');
  await expect(launcher.locator('svg')).toBeVisible();
  const launcherSize = await launcher.boundingBox();
  expect(launcherSize?.width).toBe(launcherSize?.height);
  expect(launcherSize?.width).toBe(48);
  await launcher.click();
  expect(page.url()).toBe(originalUrl);
  const composer = page.getByRole('textbox', { name: 'Nhắn tin cho trợ lý' });
  await expect(composer).toBeEnabled();
  await composer.fill('Hello');
  const send = page.getByRole('button', { name: 'Gửi', exact: true });
  await expect(send).toHaveCSS('cursor', 'pointer');
  await send.click();
  await expect(page.getByText('Hello from the streaming assistant.', { exact: true })).toBeVisible();
  expect(messageRequest).toEqual({ content: 'Hello' });
  await page.reload();
  await page.getByRole('button', { name: 'Mở trợ lý', exact: true }).click();
  await expect(page.getByText('Hello from the streaming assistant.', { exact: true })).toBeVisible();
  const clear = page.getByRole('button', { name: 'Xóa hội thoại', exact: true });
  await expect(clear).toHaveCSS('cursor', 'pointer');
  await clear.click();
  await page.getByRole('button', { name: 'Xóa và bắt đầu mới', exact: true }).click();
  await expect(page.getByText('Bạn muốn viết gì?', { exact: true })).toBeVisible();
  await expect(page.getByText('Sử dụng Gemini', { exact: true })).toHaveCount(0);
  await expect(page.locator('.ai-scope')).toHaveCount(0);
  await expect(page.getByText('Lịch sử tạm thời lưu 24 giờ', { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 680 });
  const panel = page.getByRole('dialog', { name: 'Trợ lý soạn thảo' });
  const panelBox = await panel.boundingBox();
  const avatarBox = await page.getByRole('button', { name: 'Thu gọn trợ lý', exact: true }).boundingBox();
  expect(panelBox).not.toBeNull();
  expect(avatarBox).not.toBeNull();
  expect(panelBox!.width).toBeLessThan(320);
  expect(panelBox!.height).toBeLessThanOrEqual(500);
  expect(panelBox!.y + panelBox!.height).toBeLessThan(avatarBox!.y);
  expect(320 - avatarBox!.x - avatarBox!.width).toBeLessThanOrEqual(24);
  expect(680 - avatarBox!.y - avatarBox!.height).toBeLessThanOrEqual(24);
  await page.screenshot({ path: test.info().outputPath('assistant-widget.png') });
  const close = page.getByRole('button', { name: 'Đóng trợ lý', exact: true });
  await expect(close).toHaveCSS('cursor', 'pointer');
  await close.click();
  await expect(panel).not.toBeVisible();
  await expect(page.getByRole('button', { name: 'Mở trợ lý', exact: true })).toBeFocused();
});

test('assistant recovers when deletion succeeds but creating a replacement fails', async ({ page }) => {
  let deleted = false;
  let failReplacement = true;
  await page.route('**/ai-api/v1/**', async route => {
    const request = route.request();
    if (request.url().endsWith('/session')) return route.fulfill({ json: localSession });
    if (request.method() === 'DELETE') {
      deleted = true;
      return route.fulfill({ json: { deleted: true } });
    }
    if (deleted && failReplacement) {
      failReplacement = false;
      return route.fulfill({ status: 503, json: { error: 'service_unavailable' } });
    }
    return route.fulfill({ json: { id: deleted ? 'replacement' : 'original', messages: [] } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Mở trợ lý', exact: true }).click();
  const composer = page.getByRole('textbox', { name: 'Nhắn tin cho trợ lý' });
  await expect(composer).toBeEnabled();
  await page.getByRole('button', { name: 'Xóa hội thoại', exact: true }).click();
  await page.getByRole('button', { name: 'Xóa và bắt đầu mới', exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(composer).toBeDisabled();
  expect(await page.evaluate(() => localStorage.getItem('syncwrite:ai:conversation'))).toBeNull();
  await page.getByRole('button', { name: 'Kết nối lại', exact: true }).click();
  await expect(composer).toBeEnabled();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('syncwrite:ai:conversation'))).toBe('replacement');
});

test('closing during initialization allows a fresh request when the panel reopens', async ({ page }) => {
  let holdInitialization = true;
  const pending: Array<() => void> = [];
  let conversations = 0;
  await page.route('**/ai-api/v1/**', async route => {
    if (route.request().url().endsWith('/session')) {
      if (holdInitialization) await new Promise<void>(resolve => pending.push(resolve));
      await route.fulfill({ json: localSession }).catch(() => undefined);
      return;
    }
    conversations++;
    return route.fulfill({ json: { id: 'current', messages: [] } });
  });
  await page.goto('/');
  const firstRequest = page.waitForRequest('**/ai-api/v1/session');
  await page.getByRole('button', { name: 'Mở trợ lý', exact: true }).click();
  await firstRequest;
  await page.getByRole('button', { name: 'Đóng trợ lý', exact: true }).click();
  holdInitialization = false;
  await page.getByRole('button', { name: 'Mở trợ lý', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Nhắn tin cho trợ lý' })).toBeEnabled();
  for (const release of pending) release();
  expect(conversations).toBe(1);
  expect(await page.evaluate(() => localStorage.getItem('syncwrite:ai:conversation'))).toBe('current');
});

test('assistant accepts images and pasted spreadsheets and renders aligned reply tables', async ({ page }) => {
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aHHsAAAAASUVORK5CYII=';
  const text = 'Kết quả\n\n| Tên | Điểm |\n| :---: | ---: |\n| **An** | 9 |';
  let sent;
  await page.route('**/ai-api/v1/**', route => {
    if (route.request().url().endsWith('/session')) return route.fulfill({ json: localSession });
    if (route.request().url().endsWith('/messages')) {
      sent = route.request().postDataJSON();
      return route.fulfill({ contentType: 'text/event-stream', body:
        'event: done\ndata: ' + JSON.stringify({ text, status: 'completed', message_code: null }) + '\n\n' });
    }
    return route.fulfill({ json: { id: 'with-images', messages: [] } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Mở trợ lý', exact: true }).click();
  const composer = page.getByRole('textbox', { name: 'Nhắn tin cho trợ lý' });
  await page.getByRole('button', { name: 'Chèn bảng vào tin nhắn' }).click();
  await expect(composer).toHaveValue(/\| Cột 1 \| Cột 2 \|/);
  await composer.fill('');
  const file = page.locator('.ai-composer input[type=file]');
  await file.setInputFiles({ name: 'large.png', mimeType: 'image/png', buffer: Buffer.alloc(5 * 1024 * 1024 + 1) });
  await expect(page.locator('.ai-composer [role=alert]')).toContainText('5 MiB');
  await file.setInputFiles({ name: 'test.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await expect(page.getByAltText('Ảnh đính kèm')).toBeVisible();
  await page.getByRole('button', { name: 'Gỡ ảnh' }).click();
  await expect(page.getByRole('button', { name: 'Gửi', exact: true })).toBeDisabled();
  await composer.evaluate((element, png) => {
    const clipboardData = new DataTransfer();
    const bytes = Uint8Array.from(atob(png), c => c.charCodeAt(0));
    clipboardData.items.add(new File([bytes], 'paste.png', { type: 'image/png' }));
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true }));
    const grid = new DataTransfer();
    grid.setData('text/plain', 'Tên\tĐiểm\nAn\t9');
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: grid, bubbles: true }));
  }, png);
  await page.getByRole('button', { name: 'Gửi', exact: true }).click();
  const cells = page.locator('.ai-message--assistant td');
  await expect(cells.first().locator('strong')).toHaveText('An');
  await expect(cells.first()).toHaveCSS('text-align', 'center');
  await expect(cells.last()).toHaveCSS('text-align', 'right');
  await expect(cells.last()).toHaveCSS('vertical-align', 'middle');
  expect(sent).toEqual({ image: 'data:image/png;base64,' + png, content: '| Tên | Điểm |\n| --- | --- |\n| An | 9 |' });
});

test('assistant renders toolbar formatting during replies and history, with user input kept literal', async ({ page }) => {
  const text = '# Case file\n\n## Evidence\n\n### Older subsection\n\n'
    + 'A **bold clue**, an *italic note*, and ***both together***.\n\n'
    + '- First clue\n- Second clue\n\n3. Third step\n4. Fourth step\n\n'
    + '<img src=x onerror="window.aiMarkupExecuted=true">\n\n'
    + '![Remote image](https://example.invalid/image.png)\n\n'
    + '[Unsafe link](javascript:alert(1))\n\n`Plain code content`';
  let saved = false;
  await page.route('**/ai-api/v1/**', route => {
    if (route.request().url().endsWith('/session')) return route.fulfill({ json: localSession });
    if (route.request().url().endsWith('/messages')) {
      saved = true;
      const split = text.indexOf('bold clue') + 3;
      return route.fulfill({ contentType: 'text/event-stream', body:
        `event: delta\ndata: ${JSON.stringify({ text: text.slice(0, split) })}\n\n`
        + `event: delta\ndata: ${JSON.stringify({ text: text.slice(split) })}\n\n`
        + `event: done\ndata: ${JSON.stringify({ text, status: 'completed', message_code: null })}\n\n` });
    }
    return route.fulfill({ json: {
      id: 'formatted', messages: saved ? [{ role: 'assistant', content: text }] : [],
    } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Mở trợ lý', exact: true }).click();
  const composer = page.getByRole('textbox', { name: 'Nhắn tin cho trợ lý' });
  await expect(composer).toBeEnabled();
  await composer.fill('**literal user input**');
  await page.getByRole('button', { name: 'Gửi', exact: true }).click();
  await expect(page.locator('.ai-message--user .ai-message-text')).toHaveText('**literal user input**');
  await expect(page.locator('.ai-message--user strong')).toHaveCount(0);

  const assertFormatting = async () => {
    const reply = page.locator('.ai-message--assistant');
    await expect(reply.getByRole('heading', { name: 'Case file', level: 1 })).toBeVisible();
    await expect(reply.getByRole('heading', { name: 'Evidence', level: 2 })).toBeVisible();
    await expect(reply.getByRole('heading', { name: 'Older subsection', level: 2 })).toBeVisible();
    await expect(reply.locator('h3, h4, h5, h6')).toHaveCount(0);
    await expect(reply.locator('strong').filter({ hasText: 'bold clue' })).toBeVisible();
    await expect(reply.locator('em').filter({ hasText: 'italic note' })).toBeVisible();
    await expect(reply.locator('em strong, strong em')).toHaveText('both together');
    await expect(reply.locator('ul > li')).toHaveCount(2);
    await expect(reply.locator('ol')).toHaveAttribute('start', '3');
    await expect(reply.locator('ol > li')).toHaveCount(2);
    await expect(reply.locator('img, a, script, code, pre, blockquote')).toHaveCount(0);
    await expect(reply).toContainText('<img src=x onerror="window.aiMarkupExecuted=true">');
    await expect(reply).toContainText('Remote image');
    await expect(reply).toContainText('Plain code content');
    expect(await page.evaluate(() => 'aiMarkupExecuted' in window)).toBe(false);
  };
  await assertFormatting();
  await page.reload();
  await page.getByRole('button', { name: 'Mở trợ lý', exact: true }).click();
  await assertFormatting();
});

test('a failed chat formatter download keeps the document editable offline', async ({ page, context }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/ai-api/v1/**', (route) => route.fulfill({
    json: route.request().url().endsWith('/session')
      ? localSession
      : { id: 'offline', messages: [{ role: 'assistant', content: '**Hello**' }] },
  }));
  await page.route('**/features/ai/components/FormattedText.tsx*', (route) => route.abort('internetdisconnected'));
  await page.goto(`/?doc=assistant-offline-${crypto.randomUUID()}`);
  await expect(page.locator('.sync-badge')).toHaveText('Đã đồng bộ');
  const editor = page.locator('.tiptap-editor');
  await editor.fill('Before');
  await page.getByRole('button', { name: 'Mở trợ lý', exact: true }).click();
  await expect(page.locator('.ai-message-text')).toHaveText('**Hello**');
  await page.getByRole('button', { name: 'Đóng trợ lý', exact: true }).click();
  await context.setOffline(true);
  await expect(page.getByRole('button', { name: 'Đang ngoại tuyến', exact: true })).toBeDisabled();
  await expect(editor).toHaveText('Before');
  await editor.fill('After');
  await expect(page.locator('.local-save-status')).toHaveText('Đã lưu trên thiết bị');
  expect(errors).toEqual([]);
});
