import { test, expect, type Page } from '@playwright/test';

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aHHsAAAAASUVORK5CYII=';

async function pasteImage(page: Page, type = 'image/png', size?: number, count = 1) {
  await page.locator('.tiptap-editor').focus();
  await page.evaluate(({ png, type, size, count }) => {
    const bytes = size ? new Uint8Array(size) : Uint8Array.from(atob(png), (character) => character.charCodeAt(0));
    const clipboardData = new DataTransfer();
    for (let index = 0; index < count; index += 1) clipboardData.items.add(new File([bytes], 'clipboard-' + index + '.png', { type }));
    document.querySelector('.tiptap-editor')!.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  }, { png, type, size, count });
}

test('pasted images synchronize, persist after reload and render in history previews', async ({ page, context }) => {
  await page.goto('/');
  await page.getByRole('textbox', { name: 'Tên tài liệu mới' }).fill('Tài liệu có ảnh');
  await page.getByRole('button', { name: 'Tạo tài liệu', exact: true }).click();
  await expect(page.locator('.tiptap-editor')).toBeVisible();
  const peer = await context.newPage();
  await peer.goto(page.url());
  await expect(peer.locator('.tiptap-editor')).toBeVisible();
  await pasteImage(page);
  const image = page.locator('.tiptap-editor img[src]');
  await expect(image).toHaveCount(1);
  const src = await image.getAttribute('src');
  await expect(peer.locator('.tiptap-editor img[src]')).toHaveAttribute('src', src!);
  await expect.poll(() => image.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
  const handle = page.locator('.image-resize');
  await handle.focus();
  await handle.press('ArrowRight');
  await expect(image).toHaveAttribute('width', '33');
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + 8, box.y + 8);
  await page.mouse.down();
  await page.mouse.move(box.x + 208, box.y + 8);
  await page.mouse.up();
  await expect(peer.locator('.tiptap-editor img')).toHaveAttribute('width', '233');
  await handle.press('ArrowLeft');
  await expect(peer.locator('.tiptap-editor img')).toHaveAttribute('width', '201');
  await image.click();
  await page.getByRole('button', { name: 'Căn giữa', exact: true }).click();
  await expect(peer.locator('.document-image')).toHaveAttribute('data-align', 'center');
  await page.reload();
  await expect(page.locator('.tiptap-editor img')).toHaveAttribute('width', '201');
  await expect(page.locator('.document-image')).toHaveAttribute('data-align', 'center');
  await expect(page.locator('.tiptap-editor img[src]')).toHaveAttribute('src', src!);
  await expect(page.locator('.doc-switcher-trigger')).toHaveText('Tài liệu có ảnh');
  await page.getByRole('button', { name: 'Lịch sử phiên bản', exact: true }).click();
  await expect(page.locator('.history-panel [data-version-id]').first()).toBeVisible({ timeout: 10000 });
  await page.locator('.history-panel [data-version-id]').first().click();
  const preview = page.frameLocator('iframe').locator('img');
  await expect(preview).toHaveAttribute('src', src!);
  await expect(preview).toHaveAttribute('data-align', 'center');
  await expect.poll(() => preview.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
});

test('image alignment moves the image and keeps the selection for the next command', async ({ page }) => {
  await page.goto('/?doc=image-align-' + crypto.randomUUID());
  await expect(page.locator('.tiptap-editor')).toBeVisible();
  await pasteImage(page);
  const image = page.locator('.document-image img');
  const handle = page.locator('.image-resize');
  await handle.press('ArrowRight');
  await expect(image).toHaveAttribute('width', '33');
  await image.click();
  const controls = page.getByRole('group', { name: 'Căn lề ảnh' });
  await expect(controls.getByRole('button')).toHaveCount(3);
  for (const [name, fraction] of [['Căn giữa', 0.5], ['Căn phải', 1], ['Căn trái', 0]] as const) {
    const button = controls.getByRole('button', { name });
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => image.evaluate((img, fraction) => {
      const editor = img.closest('.tiptap-editor')!;
      const bounds = editor.getBoundingClientRect();
      const style = getComputedStyle(editor);
      const left = bounds.left + parseFloat(style.paddingLeft);
      const right = bounds.right - parseFloat(style.paddingRight);
      const box = img.getBoundingClientRect();
      return Math.abs(box.left - left - (right - left - box.width) * fraction);
    }, fraction)).toBeLessThan(1);
  }
});

test('mobile image controls resize from the free edge and keep alignment', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/?doc=image-mobile-' + crypto.randomUUID());
  await expect(page.locator('.tiptap-editor')).toBeVisible();
  await pasteImage(page);
  const image = page.locator('.document-image img');
  const handle = page.locator('.image-resize');
  await handle.press('ArrowRight');
  await expect(image).toHaveAttribute('width', '33');
  for (const [name, align, distance, width] of [
    ['Căn giữa', 'center', 30, 93],
    ['Căn phải', 'right', -20, 113],
  ] as const) {
    await image.click();
    await page.getByRole('button', { name: 'Chọn căn lề ảnh' }).click();
    await page.getByRole('option', { name }).click();
    await expect(page.locator('.document-image')).toHaveAttribute('data-align', align);
    const box = (await handle.boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + distance, y);
    await page.mouse.up();
    await expect(image).toHaveAttribute('width', String(width));
    await expect(page.locator('.document-image')).toHaveAttribute('data-align', align);
  }
});

test('pasting multiple clipboard images keeps each image and supports undo', async ({ page }) => {
  await page.goto('/?doc=image-batch-' + crypto.randomUUID());
  await expect(page.locator('.tiptap-editor')).toBeVisible();
  await pasteImage(page, 'image/png', undefined, 2);
  await expect(page.locator('.tiptap-editor img[src]')).toHaveCount(2);
  await expect(page.locator('.tiptap-editor img[src]').first()).toHaveAttribute('alt', 'clipboard-0.png');
  await expect(page.locator('.tiptap-editor img[src]').last()).toHaveAttribute('alt', 'clipboard-1.png');
  await page.getByRole('button', { name: 'Hoàn tác', exact: true }).click();
  await expect(page.locator('.tiptap-editor img[src]')).toHaveCount(0);
});

test('paste errors explain unsupported, oversized and offline images without changing content', async ({ page, context }) => {
  await page.goto('/?doc=image-errors-' + crypto.randomUUID());
  await expect(page.locator('.tiptap-editor')).toBeVisible();
  await page.locator('.tiptap-editor').fill('Giữ nội dung');
  await pasteImage(page, 'image/svg+xml');
  await expect(page.getByRole('alert')).toContainText('Chỉ hỗ trợ');
  await pasteImage(page, 'image/png', 5 * 1024 * 1024 + 1);
  await expect(page.getByRole('alert')).toContainText('5 MiB');
  await context.setOffline(true);
  await pasteImage(page);
  await expect(page.getByRole('alert')).toContainText('Cần kết nối');
  await expect(page.locator('.tiptap-editor')).toHaveText('Giữ nội dung');
  await expect(page.locator('.tiptap-editor img')).toHaveCount(0);
});

test('an image upload keeps its original paste position through concurrent edits', async ({ page, context }) => {
  const url = '/?doc=image-position-' + crypto.randomUUID();
  await page.goto(url);
  await page.locator('.tiptap-editor').fill('Before\nAnchor\nAfter');
  const peer = await context.newPage();
  await peer.goto(url);
  await expect(peer.locator('.tiptap-editor p')).toHaveCount(3);
  let releaseUpload!: () => void;
  const gate = new Promise<void>((resolve) => { releaseUpload = resolve; });
  await page.route('**/api/images?*', async (route) => { await gate; await route.continue(); });
  await page.bringToFront();
  await page.locator('.tiptap-editor p').nth(1).click();
  await page.keyboard.press('End');
  const uploading = page.waitForRequest((request) => new URL(request.url()).pathname === '/api/images');
  await pasteImage(page);
  await uploading;
  await peer.bringToFront();
  await peer.locator('.tiptap-editor p').first().click();
  await peer.keyboard.type(' concurrent edit');
  await expect(page.locator('.tiptap-editor p').first()).toContainText('concurrent edit');
  releaseUpload();
  const image = page.locator('.tiptap-editor img[src]');
  await expect(image).toHaveCount(1);
  expect(await image.evaluate((image) => image.closest('figure')?.previousElementSibling?.textContent)).toBe('Anchor');
  await expect(page.locator('.tiptap-editor p').last()).toHaveText('After');
  await expect(peer.locator('.tiptap-editor img[src]')).toHaveCount(1);
});
