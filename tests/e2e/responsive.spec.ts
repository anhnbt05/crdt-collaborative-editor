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

async function clickTool(page: Page, name: string) {
  const more = page.getByRole('button', { name: 'Công cụ khác', exact: true });
  if (await more.isVisible()) await more.click();
  await page.getByRole('button', { name, exact: true }).click();
}

async function expectToolbarLayout(page: Page, mobile: boolean) {
  const labels = ['In đậm', 'In nghiêng', 'Tiêu đề 1', 'Tiêu đề 2', 'Căn đều hai bên', 'Danh sách đánh số'];
  const [bold, italic, h1, h2, justify, orderedList] = await Promise.all(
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
    expect(bold.y).toBeLessThan(h1.y);
    expect(await page.locator('.toolbar').evaluate((element) => element.getBoundingClientRect().height)).toBeLessThanOrEqual(110);
    for (const name of labels) {
      const size = await page.getByRole('button', { name, exact: true }).evaluate((element) => {
        const { width, height } = element.getBoundingClientRect();
        return { width, height };
      });
      expect(size.width).toBeGreaterThanOrEqual(40);
      expect(size.height).toBeGreaterThanOrEqual(40);
    }
    await expect(page.getByRole('button', { name: 'Lịch sử phiên bản', exact: true })).toBeHidden();
  } else {
    const history = await page.getByRole('button', { name: 'Lịch sử phiên bản', exact: true })
      .evaluate((element) => ({ x: element.getBoundingClientRect().x }));
    expect(history.x).toBeGreaterThan(orderedList.x);
  }
}

test.describe('Responsive editor', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(`/?user=VeryLongCollaboratorNameForMobile&doc=responsive-long-document-name-${Date.now()}`);
    await expect(page.locator('.tiptap-editor')).toBeVisible();
  });

  for (const viewport of [
    { width: 320, height: 640 },
    { width: 375, height: 667 },
    { width: 768, height: 1024 },
    { width: 1024, height: 768 },
  ]) {
    test(`layout, inline editing and popovers fit at ${viewport.width}px`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await expectViewportFit(page);
      await expectToolbarLayout(page, viewport.width <= 640);
      if (viewport.width <= 640) {
        const statusButton = await page.locator('.status-btn').boundingBox();
        expect(statusButton?.height).toBeGreaterThanOrEqual(44);
      }

      await page.locator('.status-btn.disconnect').click();
      await expect(page.locator('.status-btn.reconnect')).toBeVisible();
      await expectViewportFit(page);
      await page.locator('.status-btn.reconnect').click();

      for (const [label, selector] of [
        ['Phiên bản ứng dụng', '.release-popover'],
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

      await clickTool(page, 'Mục lục tài liệu');
      await expect(outline).toBeVisible();
      await expect(outline).toHaveAttribute('aria-modal', 'true');
      await expect(outline.getByRole('button', { name: 'Đóng mục lục' })).toBeFocused();
      await expect(backdrop).toBeVisible();
      await backdrop.click({ position: { x: viewport.width - 10, y: 40 } });
      await expect(outline).toBeHidden();

      await clickTool(page, 'Mục lục tài liệu');
      await clickTool(page, 'Lịch sử phiên bản');
      await expect(history).toBeVisible();
      await expect(history).toHaveAttribute('aria-modal', 'true');
      await expect(history.getByRole('button', { name: 'Đóng lịch sử' })).toBeFocused();
      await expect(outline).toBeHidden();
      await page.getByRole('button', { name: 'Đóng lịch sử' }).click();
      await expect(history).toBeHidden();

      await clickTool(page, 'Lịch sử phiên bản');
      await page.keyboard.press('Escape');
      await expect(history).toBeHidden();

      await clickTool(page, 'Lịch sử phiên bản');
      await clickTool(page, 'Mục lục tài liệu');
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

    await page.setViewportSize({ width: 1024, height: 768 });
    await expect(page.locator('.outline-panel')).toBeHidden();
    await expect(page.locator('.history-panel')).toBeVisible();
    expect(await page.locator('.tiptap-editor').evaluate((element) => {
      const css = getComputedStyle(element);
      return element.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
    })).toBeGreaterThanOrEqual(600);
    await page.locator('.drawer-backdrop').click({ position: { x: 20, y: 20 } });
    await expect(page.locator('.history-panel')).toBeHidden();
  });

  test('popovers reposition on resize and dismiss on outside pointer input', async ({ page }) => {
    await page.getByRole('button', { name: 'Chọn chủ đề giao diện' }).click();
    await page.setViewportSize({ width: 375, height: 667 });
    await expectPopoverFit(page, page.locator('.theme-popover'));

    await page.getByRole('button', { name: 'Chọn phông chữ tài liệu' }).click();
    await clickTool(page, 'Lịch sử phiên bản');
    await expect(page.locator('.font-popover')).toBeHidden();
  });

  test('selecting an outline heading closes the compact drawer', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.locator('.tiptap-editor').fill('Heading to navigate');
    await page.getByRole('button', { name: 'Tiêu đề 1' }).click();
    await clickTool(page, 'Mục lục tài liệu');
    await page.locator('.outline-item').click();
    await expect(page.locator('.outline-panel')).toBeHidden();
    await expect(page.locator('.tiptap-editor')).toBeFocused();
  });

  test('empty guidance stays outside document content and returns after clearing', async ({ page }) => {
    const editor = page.getByRole('textbox', { name: 'Nội dung tài liệu', exact: true });
    const hint = page.locator('.editor-empty-hint');
    await expect(hint).toBeVisible();
    await expect(editor).toHaveText('');
    await editor.fill('Nội dung bản nháp');
    await expect(hint).toBeHidden();
    await editor.fill('');
    await expect(hint).toBeVisible();
    await expect(editor).toHaveText('');
  });

  test('app version identifies development and reports clipboard errors without hiding metadata', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await expect(page).toHaveTitle('SyncWrite');
    await expect(page.locator('.brand-title')).toHaveText('SyncWrite');
    await expect(page.locator('.brand-logo-img')).toHaveJSProperty('naturalWidth', 128);
    await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', '/favicon.png');
    await page.getByRole('button', { name: 'Phiên bản ứng dụng', exact: true }).click();
    const details = page.getByRole('region', { name: 'Thông tin phiên bản ứng dụng' });
    await expect(details.locator('strong').first()).toHaveText('SyncWrite');
    await expect(details).toContainText('Development');
    await expect(page.getByTestId('app-release-version')).not.toBeEmpty();
    await expect(page.getByTestId('app-release-build')).not.toBeEmpty();
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: () => Promise.reject(new Error('Clipboard denied')) },
      });
    });
    await page.getByRole('button', { name: 'Sao chép phiên bản', exact: true }).click();
    await expect(details.getByRole('alert')).toContainText('Không sao chép được');
    await expect(page.getByTestId('app-release-build')).toBeVisible();
    await expectViewportFit(page);
  });

  test('mobile tools dismiss with Escape and outside input and keep editing actions available', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    const more = page.getByRole('button', { name: 'Công cụ khác', exact: true });
    const menu = page.locator('.toolbar-more-popover');
    await more.focus();
    await page.keyboard.press('Enter');
    await expect(menu).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Tải Markdown', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(more).toBeFocused();
    await more.click();
    await page.locator('.tiptap-editor').click({ position: { x: 10, y: 100 } });
    await expect(menu).toBeHidden();

    await page.locator('.tiptap-editor').fill('Nội dung để hoàn tác');
    await clickTool(page, 'Hoàn tác');
    await expect(page.locator('.tiptap-editor')).toHaveText('');
    await page.getByRole('button', { name: 'Làm lại', exact: true }).click();
    await expect(page.locator('.tiptap-editor')).toContainText('Nội dung để hoàn tác');
    await page.keyboard.press('Escape');
    const download = page.waitForEvent('download');
    await clickTool(page, 'Tải Markdown');
    expect((await download).suggestedFilename()).toMatch(/\.md$/);
    await expect(menu).toBeHidden();
  });
});
