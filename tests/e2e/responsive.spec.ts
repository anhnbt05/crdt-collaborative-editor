import { test, expect, type Locator, type Page } from '@playwright/test';

async function expectViewportFit(page: Page) {
  await expect.poll(() => page.evaluate(() => {
    const viewport = document.documentElement;
    const chrome = ['.app-header', '.status-bar'].map((selector) =>
      document.querySelector(selector)?.getBoundingClientRect(),
    );
    return viewport.scrollWidth <= window.innerWidth
      && chrome.every((rect) => rect && rect.left >= 0 && rect.right <= window.innerWidth + 1)
      && (chrome[1]?.bottom ?? Infinity) <= window.innerHeight + 1;
  })).toBe(true);
}

async function expectPopoverFit(page: Page, popover: Locator) {
  await expect(popover).toBeVisible();
  await expect.poll(() => popover.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return rect.left >= 0 && rect.right <= document.documentElement.clientWidth;
  })).toBe(true);
  await page.keyboard.press('Escape');
  await expect(popover).toBeHidden();
}

async function expectToolbarLayout(page: Page, mobile: boolean) {
  const labels = ['In đậm', 'In nghiêng', 'Tiêu đề 1', 'Tiêu đề 2', 'Căn đều hai bên', 'Danh sách đánh số', 'Lịch sử phiên bản'];
  const [bold, italic, h1, h2, justify, orderedList, history] = await Promise.all(
    labels.map((name) => page.getByRole('button', { name, exact: true })
      .evaluate((element) => {
        const { x, y } = element.getBoundingClientRect();
        return { x, y };
      })),
  );

  expect(Math.abs(bold.y - italic.y)).toBeLessThanOrEqual(2);
  for (const button of [h2, justify, orderedList]) {
    expect(Math.abs(h1.y - button.y)).toBeLessThanOrEqual(2);
  }
  if (mobile) {
    expect(history.y).toBeLessThan(bold.y);
  } else {
    expect(history.x).toBeGreaterThan(orderedList.x);
  }
}

test.describe('Responsive editor', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(`/?user=VeryLongCollaboratorNameForMobile&doc=responsive-long-document-name-${Date.now()}`);
    await expect(page.locator('.tiptap-editor')).toBeVisible();
  });

  for (const viewport of [{ width: 375, height: 667 }, { width: 768, height: 1024 }]) {
    test(`layout, inline editing and popovers fit at ${viewport.width}px`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await expectViewportFit(page);
      await expectToolbarLayout(page, viewport.width <= 640);

      await page.locator('.status-btn.disconnect').click();
      await expect(page.locator('.status-btn.reconnect')).toBeVisible();
      await expectViewportFit(page);
      await page.locator('.status-btn.reconnect').click();

      for (const [label, selector] of [
        ['Chọn phông chữ tài liệu', '.font-popover'],
        ['Chọn chủ đề giao diện', '.theme-popover'],
      ]) {
        await page.getByRole('button', { name: label }).click();
        await expectPopoverFit(page, page.locator(selector));
      }

      for (const [trigger, label] of [
        ['.doc-switcher-trigger', 'Tên tài liệu'],
        ['.user-pill', 'Tên hiển thị của bạn'],
      ]) {
        await page.locator(trigger).click();
        await expect(page.getByRole('textbox', { name: label, exact: true })).toBeVisible();
        await expectViewportFit(page);
        await page.keyboard.press('Escape');
      }
    });

    test(`drawers are exclusive and dismissible at ${viewport.width}px`, async ({ page }) => {
      await page.setViewportSize(viewport);
      const outline = page.locator('.outline-panel');
      const history = page.locator('.history-panel');
      const backdrop = page.locator('.drawer-backdrop');

      await page.getByRole('button', { name: 'Mục lục tài liệu' }).click();
      await expect(outline).toBeVisible();
      await expect(backdrop).toBeVisible();
      await backdrop.click({ position: { x: viewport.width - 10, y: 40 } });
      await expect(outline).toBeHidden();

      await page.getByRole('button', { name: 'Mục lục tài liệu' }).click();
      await page.getByRole('button', { name: 'Lịch sử phiên bản' }).click();
      await expect(history).toBeVisible();
      await expect(outline).toBeHidden();
      await page.getByRole('button', { name: 'Đóng lịch sử' }).click();
      await expect(history).toBeHidden();

      await page.getByRole('button', { name: 'Lịch sử phiên bản' }).click();
      await page.keyboard.press('Escape');
      await expect(history).toBeHidden();

      await page.getByRole('button', { name: 'Lịch sử phiên bản' }).click();
      await page.getByRole('button', { name: 'Mục lục tài liệu' }).click();
      await expect(outline).toBeVisible();
      await expect(history).toBeHidden();
    });
  }

  test('resizing to an overlay keeps only the most recently opened drawer', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByRole('button', { name: 'Mục lục tài liệu' }).click();
    await page.getByRole('button', { name: 'Lịch sử phiên bản' }).click();
    await expect(page.locator('.outline-panel')).toBeVisible();
    await expect(page.locator('.history-panel')).toBeVisible();
    await expect(page.locator('.drawer-backdrop')).toBeHidden();

    await page.setViewportSize({ width: 768, height: 1024 });
    await expect(page.locator('.outline-panel')).toBeHidden();
    await expect(page.locator('.history-panel')).toBeVisible();
    await page.locator('.drawer-backdrop').click({ position: { x: 20, y: 20 } });
    await expect(page.locator('.history-panel')).toBeHidden();
  });

  test('popovers reposition on resize and dismiss on outside pointer input', async ({ page }) => {
    await page.getByRole('button', { name: 'Chọn chủ đề giao diện' }).click();
    await page.setViewportSize({ width: 375, height: 667 });
    await expectPopoverFit(page, page.locator('.theme-popover'));

    await page.getByRole('button', { name: 'Chọn phông chữ tài liệu' }).click();
    await page.getByRole('button', { name: 'Lịch sử phiên bản' }).click();
    await expect(page.locator('.font-popover')).toBeHidden();
  });

  test('selecting an outline heading closes the compact drawer', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.locator('.tiptap-editor').fill('Heading to navigate');
    await page.getByRole('button', { name: 'Tiêu đề 1' }).click();
    await page.getByRole('button', { name: 'Mục lục tài liệu' }).click();
    await page.locator('.outline-item').click();
    await expect(page.locator('.outline-panel')).toBeHidden();
    await expect(page.locator('.tiptap-editor')).toBeFocused();
  });
});
