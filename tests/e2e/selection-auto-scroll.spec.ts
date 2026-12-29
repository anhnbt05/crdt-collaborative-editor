import { test, expect } from '@playwright/test';

const LONG_DOCUMENT = Array.from(
  { length: 60 },
  (_, index) => `Đoạn văn bản thứ ${index + 1} dùng để kiểm tra tự động cuộn khi kéo chọn nội dung.`,
).join('\n');

test('dragging selection past the bottom edge scrolls the viewport and extends the highlighted text', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 640 });
  await page.goto('/?doc=selection-autoscroll-down-' + crypto.randomUUID());

  const editor = page.locator('.tiptap-editor');
  const viewport = page.locator('.editor-viewport');
  await editor.fill(LONG_DOCUMENT);
  await expect(editor.locator('p')).toHaveCount(60);

  await viewport.evaluate(el => { el.scrollTop = 0; });
  const viewportBox = (await viewport.boundingBox())!;
  const firstParagraph = (await editor.locator('p').first().boundingBox())!;

  const initiallyVisibleCount = await editor.locator('p').evaluateAll(
    (elements, bottom) => elements.filter(el => el.getBoundingClientRect().top < bottom).length,
    viewportBox.y + viewportBox.height,
  );

  await page.mouse.move(firstParagraph.x + 12, firstParagraph.y + firstParagraph.height / 2);
  await page.mouse.down();
  await page.mouse.move(firstParagraph.x + 40, viewportBox.y + viewportBox.height + 24, { steps: 8 });

  await expect.poll(
    () => viewport.evaluate(el => el.scrollTop),
    { timeout: 5000 },
  ).toBeGreaterThan(300);

  const selectedText = await page.evaluate(() => window.getSelection()?.toString() ?? '');
  expect(selectedText).toContain('Đoạn văn bản thứ 1');
  expect(selectedText).toContain(`Đoạn văn bản thứ ${initiallyVisibleCount + 4}`);

  // Moving back to the middle of the viewport pauses auto-scroll.
  await page.mouse.move(viewportBox.x + viewportBox.width / 2, viewportBox.y + viewportBox.height / 2);
  const scrollWhenPaused = await viewport.evaluate(el => el.scrollTop);
  await page.waitForTimeout(150);
  expect(await viewport.evaluate(el => el.scrollTop)).toBe(scrollWhenPaused);

  await page.mouse.up();
  await page.waitForTimeout(150);
  expect(await viewport.evaluate(el => el.scrollTop)).toBe(scrollWhenPaused);
});

test('dragging selection past the top edge scrolls upward and extends a backward selection', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 640 });
  await page.goto('/?doc=selection-autoscroll-up-' + crypto.randomUUID());

  const editor = page.locator('.tiptap-editor');
  const viewport = page.locator('.editor-viewport');
  await editor.fill(LONG_DOCUMENT);
  await expect(editor.locator('p')).toHaveCount(60);

  const initialScrollTop = await viewport.evaluate(el => {
    el.scrollTop = el.scrollHeight;
    return el.scrollTop;
  });
  expect(initialScrollTop).toBeGreaterThan(400);

  const viewportBox = (await viewport.boundingBox())!;
  const firstVisibleIndex = await editor.locator('p').evaluateAll(
    (elements, top) => elements.findIndex(el => el.getBoundingClientRect().bottom > top),
    viewportBox.y,
  );
  const lastParagraph = (await editor.locator('p').last().boundingBox())!;

  await page.mouse.move(lastParagraph.x + lastParagraph.width - 12, lastParagraph.y + lastParagraph.height / 2);
  await page.mouse.down();
  await page.mouse.move(lastParagraph.x + 40, viewportBox.y - 24, { steps: 8 });

  await expect.poll(
    () => viewport.evaluate(el => el.scrollTop),
    { timeout: 5000 },
  ).toBeLessThan(initialScrollTop - 300);

  const selectedText = await page.evaluate(() => window.getSelection()?.toString() ?? '');
  expect(selectedText).toContain('Đoạn văn bản thứ 60');
  expect(selectedText).toContain(`Đoạn văn bản thứ ${Math.max(1, firstVisibleIndex - 3)}`);

  await page.mouse.up();
});

test('horizontal selection near the bottom edge does not trigger unintended scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 640 });
  await page.goto('/?doc=selection-autoscroll-horizontal-' + crypto.randomUUID());

  const editor = page.locator('.tiptap-editor');
  const viewport = page.locator('.editor-viewport');
  await editor.fill(LONG_DOCUMENT);
  await expect(editor.locator('p')).toHaveCount(60);

  await viewport.evaluate(el => { el.scrollTop = 0; });
  const viewportBox = (await viewport.boundingBox())!;
  const viewportBottom = viewportBox.y + viewportBox.height;

  // Position paragraph 10 squarely inside the bottom 48px edge zone.
  const targetParagraph = editor.locator('p').nth(9);
  const startScrollTop = await targetParagraph.evaluate((el, desiredY) => {
    const scroller = el.closest<HTMLElement>('.editor-viewport')!;
    const rect = el.getBoundingClientRect();
    const midY = (rect.top + rect.bottom) / 2;
    scroller.scrollTop += midY - desiredY;
    return scroller.scrollTop;
  }, viewportBottom - 20);

  const box = (await targetParagraph.boundingBox())!;
  const targetY = box.y + box.height / 2;

  await page.mouse.move(box.x + 8, targetY);
  await page.mouse.down();
  await page.mouse.move(box.x + 160, targetY, { steps: 6 });
  await page.waitForTimeout(200);
  await page.mouse.up();

  expect(await viewport.evaluate(el => el.scrollTop)).toBe(startScrollTop);
  const selectedText = await page.evaluate(() => window.getSelection()?.toString() ?? '');
  expect(selectedText.length).toBeGreaterThan(5);
});
