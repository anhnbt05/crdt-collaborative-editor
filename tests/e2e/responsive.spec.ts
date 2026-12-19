import { chromium, test, expect, type Locator, type Page } from '@playwright/test';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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
    return rect.left >= 0 && rect.right <= document.documentElement.clientWidth
      && rect.top >= 0 && rect.bottom <= window.innerHeight;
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
  const labels = ['In đậm', 'In nghiêng', 'Tiêu đề 1', 'Tiêu đề 2', mobile ? 'Chọn căn lề đoạn văn' : 'Căn đều hai bên', 'Danh sách đánh số'];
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
    expect(await page.locator('.toolbar').evaluate((element) => element.getBoundingClientRect().height)).toBeLessThanOrEqual(96);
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
    await expect(page.locator('h1')).toHaveCount(1);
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
        ['.doc-switcher-trigger', 'Liên kết hoặc mã tài liệu'],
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

  test('inline editors support keyboard submission, cancellation and outside focus', async ({ page }) => {
    for (const width of [320, 768]) {
      await page.setViewportSize({ width, height: 640 });
      await page.locator('.user-pill').click();
      await page.getByRole('textbox', { name: 'Tên hiển thị của bạn', exact: true }).fill(`Keyboard ${width}`);
      await page.keyboard.press('Tab');
      await expect(page.getByRole('button', { name: 'Lưu', exact: true })).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.locator('.user-pill')).toContainText(`Keyboard ${width}`);

      for (const [trigger, label] of [
        ['.doc-switcher-trigger', 'Liên kết hoặc mã tài liệu'],
        ['.user-pill', 'Tên hiển thị của bạn'],
      ]) {
        await page.locator(trigger).click();
        await page.getByRole('textbox', { name: label, exact: true }).fill('Canceled draft');
        await page.keyboard.press('Tab');
        await page.keyboard.press('Escape');
        await expect(page.locator(trigger)).toBeFocused();
        await expect(page.locator('.inline-edit-form')).toHaveCount(0);
        await page.locator(trigger).click();
        await page.getByRole('button', { name: 'Sao chép liên kết cộng tác', exact: true }).focus();
        await expect(page.locator('.inline-edit-form')).toHaveCount(0);
      }

      const doc = `keyboard-${width}-${Date.now()}`;
      await page.locator('.doc-switcher-trigger').click();
      await page.getByRole('textbox', { name: 'Liên kết hoặc mã tài liệu', exact: true }).fill(doc);
      await page.keyboard.press('Tab');
      await expect(page.getByRole('button', { name: 'Mở tài liệu', exact: true })).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.locator('.doc-switcher-trigger')).toHaveText(doc);
      await expect(page.locator('.tiptap-editor')).toBeVisible();
      await expectViewportFit(page);
    }
  });

  test('pickers support arrow navigation and restore focus after selection', async ({ page }) => {
    for (const label of ['Chọn phông chữ tài liệu', 'Chọn chủ đề giao diện']) {
      await page.setViewportSize({ width: 1280, height: 720 });
      const trigger = page.getByRole('button', { name: label, exact: true });
      await trigger.focus();
      await page.keyboard.press('Enter');
      const selected = page.getByRole('option', { selected: true });
      await expect(selected).toBeFocused();
      const options = page.getByRole('option');
      await page.keyboard.press('End');
      await expect(options.last()).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await expect(options.first()).toBeFocused();
      await page.keyboard.press('ArrowUp');
      await expect(options.last()).toBeFocused();
      await page.keyboard.press('Home');
      await expect(options.first()).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await expect(options.nth(1)).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(trigger).toBeFocused();
      await expect(page.getByRole('listbox')).toHaveCount(0);
      await page.keyboard.press('Enter');
      await expect(page.getByRole('option', { selected: true })).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(page.getByRole('listbox')).toHaveCount(0);
      await trigger.click();
      await page.keyboard.press('Escape');
      await expect(trigger).toBeFocused();
      await page.setViewportSize({ width: 320, height: 240 });
      await trigger.click();
      await page.keyboard.press('End');
      await page.keyboard.press('Enter');
      await trigger.click();
      await expect(page.getByRole('option', { selected: true })).toBeInViewport();
      await expectViewportFit(page);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('listbox')).toHaveCount(0);
      await expect(trigger).toBeFocused();
    }
  });

  test('share link stays available when clipboard access fails', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 480 });
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async () => { throw new Error('denied'); } },
    }));
    const share = page.getByRole('button', { name: 'Sao chép liên kết cộng tác', exact: true });
    await share.click();
    await expect(page.getByRole('alert')).toContainText('Không sao chép được');
    const link = page.getByRole('textbox', { name: 'Liên kết cộng tác', exact: true });
    await expect(link).toBeFocused();
    await expectViewportFit(page);
    const url = new URL(await link.inputValue());
    expect(url.searchParams.get('doc')).toBe(new URL(page.url()).searchParams.get('doc'));
    expect(url.searchParams.has('user')).toBe(false);
    expect(await link.evaluate((element: HTMLInputElement) => element.selectionEnd! - element.selectionStart!)).toBe((await link.inputValue()).length);
    await expectPopoverFit(page, page.locator('.share-popover'));
    await expect(share).toBeFocused();
    expect(await share.evaluate((element: HTMLButtonElement) => element.offsetWidth)).toBeGreaterThanOrEqual(40);
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {
      configurable: true, value: { writeText: async () => {} },
    }));
    await share.click();
    await expect(page.locator('[aria-live="polite"]').filter({ hasText: 'Đã sao chép liên kết' })).toHaveText('Đã sao chép liên kết');
    await expect(page.locator('.share-popover')).toHaveCount(0);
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
    await expect(page).toHaveTitle(/ - SyncWrite$/);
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

  test('document blocks wrap long text and keep their visual hierarchy', async ({ page }) => {
    await page.locator('.tiptap-editor').evaluate((element) => {
      const transfer = new DataTransfer();
      let nested = `<p>${'NộiDungKhôngCóKhoảngTrắng'.repeat(30)}</p>`;
      for (let depth = 0; depth < 20; depth++) nested = `<ul><li><p>Cấp ${depth}</p>${nested}</li></ul>`;
      transfer.setData('text/html', `<h1><span style="font-size:24px">${'ĐềMụcDài'.repeat(24)}</span></h1><blockquote><p>Ghi chú cộng tác</p></blockquote><pre><code>${'identifier_'.repeat(100)}</code></pre><p>Mã <code>inline</code></p><hr>${nested}`);
      element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));
    });
    const editor = page.locator('.tiptap-editor');
    expect(await editor.locator('blockquote').evaluate((element) => parseFloat(getComputedStyle(element).borderLeftWidth))).toBeGreaterThanOrEqual(2);
    await expect(editor.locator('pre')).toHaveCSS('white-space', 'pre-wrap');
    await expect(editor.locator('hr')).toHaveCSS('border-top-style', 'solid');
    for (const width of [320, 768, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      await expectViewportFit(page);
      expect(await editor.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
      expect(await editor.locator('pre').evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    }
  });

  test('history preview and actions stay reachable in short workspaces', async ({ page }) => {
    await page.locator('.tiptap-editor').fill('Bản nháp để kiểm tra cuộn lịch sử');
    for (const viewport of [{ width: 667, height: 320 }, { width: 320, height: 480 }]) {
      await page.setViewportSize(viewport);
      await clickTool(page, 'Lịch sử phiên bản');
      const panel = page.locator('.history-panel');
      await expect(panel.locator('.history-version').first()).toBeVisible({ timeout: 15000 });
      await panel.locator('.history-version').first().click();
      const restore = panel.getByRole('button', { name: 'Khôi phục phiên bản này', exact: true });
      await expect(restore).toBeEnabled();
      await restore.scrollIntoViewIfNeeded();
      await expect(restore).toBeInViewport();
      await expect(panel.locator('.history-header')).toBeInViewport();
      await panel.getByRole('button', { name: 'Đặt tên và ghim', exact: true }).click();
      const modal = page.getByRole('dialog', { name: 'Thông tin phiên bản', exact: true });
      await expect(modal).toBeInViewport();
      if (viewport.width <= 600) await expect(modal.getByRole('textbox', { name: 'Tên phiên bản' })).toHaveCSS('font-size', '16px');
      await page.getByRole('button', { name: 'Đóng thông tin phiên bản' }).click();
      const frame = panel.locator('iframe');
      await frame.click({ position: { x: 10, y: 10 } });
      await page.keyboard.press('Tab');
      await expect(panel.getByRole('button', { name: 'So sánh phiên bản', exact: true })).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(frame).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(panel).toBeHidden();
      await expectViewportFit(page);
    }
  });

  test('theme text has readable contrast and reduced motion is respected', async ({ page }) => {
    await page.route('**/api/history?**', async (route) => {
      const response = await route.fetch();
      const entries = await response.json();
      if (entries[0]) Object.assign(entries[0], { kind: 'restore', pinned: true });
      await route.fulfill({ response, json: entries });
    });
    await page.locator('.tiptap-editor').fill('Kiểm tra nhãn phiên bản khôi phục');
    await clickTool(page, 'Lịch sử phiên bản');
    await page.locator('.history-version').first().click();
    await expect(page.locator('.history-version.is-selected .history-version-badge')).toBeVisible();
    for (const theme of ['Light', 'Retro', 'Pastel', 'Dracula', 'Dim', 'Sunset']) {
      await page.getByRole('button', { name: 'Chọn chủ đề giao diện' }).click();
      await page.getByRole('option', { name: new RegExp(theme) }).click();
      const contrasts = await page.evaluate(() => {
        const styles = getComputedStyle(document.documentElement);
        const rgb = (token: string) => {
          const hex = styles.getPropertyValue(token).trim().slice(1);
          return [0, 2, 4].map((index) => parseInt(hex.slice(index, index + 2), 16));
        };
        const luminance = (channels: number[]) => {
          const linear = channels.map((channel) => channel / 255)
            .map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
          return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
        };
        const ratio = (foreground: number[], background: number[]) => {
          const values = [luminance(foreground), luminance(background)];
          return (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05);
        };
        const soft = styles.getPropertyValue('--accent-soft').match(/[\d.]+/g)!.map(Number);
        const ratios = ['--bg-chrome', '--bg-paper', '--bg-elevated', '--bg-subtle'].map((token) =>
          ratio(rgb('--text-muted'), rgb(token)),
        );
        for (const token of ['--bg-chrome', '--bg-paper']) {
          const background = rgb(token);
          const activeBackground = background.map((channel, index) => soft[index] * soft[3] + channel * (1 - soft[3]));
          ratios.push(ratio(rgb('--accent-text'), activeBackground));
        }
        ratios.push(ratio(rgb('--status-online'), rgb('--bg-chrome')));
        ratios.push(ratio(rgb('--accent-contrast'), rgb('--accent')));
        const badge = document.querySelector('.history-version.is-selected .history-version-badge')!;
        const badgeStyles = getComputedStyle(badge);
        const badgeColor = badgeStyles.color.match(/[\d.]+/g)!.map(Number);
        const badgeBackground = badgeStyles.backgroundColor.match(/[\d.]+/g)!.map(Number);
        const alpha = badgeBackground[3] ?? 1;
        const selectedBackground = rgb('--bg-chrome').map((channel, index) => soft[index] * soft[3] + channel * (1 - soft[3]));
        const composite = selectedBackground.map((channel, index) => badgeBackground[index] * alpha + channel * (1 - alpha));
        ratios.push(ratio(badgeColor, composite));
        return ratios;
      });
      for (const contrast of contrasts) expect(contrast, theme).toBeGreaterThanOrEqual(4.5);
      await page.getByRole('button', { name: 'Chọn chủ đề giao diện' }).click();
      await expect(page.locator('.theme-option.is-selected .theme-option-tone')).toHaveCSS('opacity', '1');
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Chọn phông chữ tài liệu' }).click();
      await expect(page.locator('.font-option.is-selected .font-option-cat')).toHaveCSS('opacity', '1');
      await page.keyboard.press('Escape');
    }
    await page.getByRole('button', { name: 'Đóng lịch sử', exact: true }).click();
    await page.setViewportSize({ width: 320, height: 640 });
    const fonts = page.getByRole('button', { name: 'Chọn phông chữ tài liệu' });
    await expect(fonts).toHaveAttribute('title', /Mặc định/);
    await expect(fonts.locator('svg').first()).toBeVisible();
    await fonts.click();
    const fontList = page.locator('.font-popover');
    await expect(fontList).toHaveCSS('animation-name', 'surface-enter');
    expect(await fontList.getByRole('option').first().evaluate((element) => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
    await page.keyboard.press('Escape');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await fonts.click();
    expect(await fontList.evaluate((element) => parseFloat(getComputedStyle(element).animationDuration))).toBeLessThan(0.001);
    await page.keyboard.press('Escape');
    await clickTool(page, 'Mục lục tài liệu');
    expect(await page.locator('.outline-panel').evaluate((element) => parseFloat(getComputedStyle(element).animationDuration))).toBeLessThan(0.001);
  });

  test('popovers stay within a short viewport after resizing and scrolling', async ({ page }) => {
    for (const viewport of [{ width: 768, height: 240 }, { width: 320, height: 240 }, { width: 641, height: 320 }]) {
      await page.setViewportSize(viewport);
      for (const [label, selector] of [
        ['Chọn phông chữ tài liệu', '.font-popover'],
        ['Chọn chủ đề giao diện', '.theme-popover'],
        ['Phiên bản ứng dụng', '.release-popover'],
      ]) {
        await page.getByRole('button', { name: label, exact: true }).click();
        const popover = page.locator(selector);
        await expect.poll(() => popover.evaluate((element) => element.getBoundingClientRect().bottom <= window.innerHeight - 5)).toBe(true);
        await popover.evaluate((element) => { element.scrollTop = element.scrollHeight; });
        await expectPopoverFit(page, popover);
      }
    }
  });

  test('long collaborator names and crowded presence fit without widening the document', async ({ page, context }) => {
    test.setTimeout(60000);
    const url = new URL(page.url());
    await page.setViewportSize({ width: 320, height: 640 });
    await page.locator('.tiptap-editor').fill('Đoạn văn cần theo dõi con trỏ cộng tác');
    const peers: Page[] = [];
    try {
      for (let index = 0; index < 5; index++) {
        const peer = await context.newPage();
        peers.push(peer);
        url.searchParams.set('user', `👩‍💻${index}${'TênDàiKhôngCóKhoảngTrắng'.repeat(20)}`);
        await peer.goto(url.href);
        const editor = peer.locator('.tiptap-editor');
        await expect(editor).toBeVisible();
        await editor.click();
        await peer.keyboard.press('Control+End');
      }
      await page.bringToFront();
      await expect(page.locator('.avatar-overflow')).toHaveText('+2');
      await expect(page.locator('.avatar')).toHaveCount(5);
      await expect(page.locator('.avatar').nth(1)).toHaveText('👩');
      const labels = page.locator('.collaboration-cursor__label');
      await expect(labels).toHaveCount(5);
      for (const width of [320, 768, 1280]) {
        await page.setViewportSize({ width, height: 640 });
        await expectViewportFit(page);
        await expect.poll(() => page.locator('.tiptap-editor').evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
        await expect.poll(() => labels.evaluateAll((elements) => {
          const bounds = document.querySelector('.tiptap-editor')!.getBoundingClientRect();
          return elements.every((element) => {
            const rect = element.getBoundingClientRect();
            return rect.left >= bounds.left && rect.right <= bounds.right;
          });
        })).toBe(true);
      }
      await page.setViewportSize({ width: 320, height: 480 });
      await page.locator('.status-btn.disconnect').click();
      await page.locator('.tiptap-editor').fill('Bản nháp offline với trạng thái lưu cục bộ');
      await expect(page.getByRole('status')).toContainText('Chờ đồng bộ lên máy chủ');
      await expectViewportFit(page);
      await expect(page.locator('.status-btn.reconnect')).toBeInViewport();
    } finally {
      await Promise.all(peers.map((peer) => peer.close()));
    }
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

for (const zoom of [1.2, 2]) {
  test(`browser zoom ${zoom * 100}% keeps controls and history usable`, async ({ baseURL }) => {
    test.setTimeout(60000);
    const profile = await mkdtemp(join(tmpdir(), 'syncwrite-zoom-'));
    await mkdir(join(profile, 'Default'));
    // Chromium stores browser zoom logarithmically under the default storage partition.
    await writeFile(join(profile, 'Default', 'Preferences'), JSON.stringify({
      partition: { default_zoom_level: { x: Math.log(zoom) / Math.log(1.2), 0: Math.log(zoom) / Math.log(1.2) } },
    }));
    const context = await chromium.launchPersistentContext(profile, {
      channel: process.env.PLAYWRIGHT_CHANNEL,
      headless: false,
      viewport: null,
      args: ['--window-size=1200,800'],
    });
    try {
      const page = context.pages()[0];
      const url = new URL(baseURL!);
      url.search = new URLSearchParams({ user: 'TênCộngTácViên'.repeat(25), doc: `zoom-${zoom}-${Date.now()}-${'TênTàiLiệu'.repeat(20)}` }).toString();
      await page.goto(url.href);
      await expect(page.locator('.tiptap-editor')).toBeVisible();
      const scale = await page.evaluate(() => ({ width: innerWidth, outerWidth }));
      expect(scale.outerWidth / scale.width).toBeGreaterThan(zoom * 0.95);
      await expectViewportFit(page);
      for (const [label, selector] of [
        ['Chọn phông chữ tài liệu', '.font-popover'],
        ['Chọn chủ đề giao diện', '.theme-popover'],
        ['Phiên bản ứng dụng', '.release-popover'],
      ]) {
        await page.getByRole('button', { name: label, exact: true }).click();
        await expectPopoverFit(page, page.locator(selector));
      }
      await page.locator('.tiptap-editor').fill('Nội dung kiểm tra ở mức zoom của trình duyệt');
      await clickTool(page, 'Lịch sử phiên bản');
      await page.locator('.history-version').first().click();
      await page.getByRole('button', { name: 'Đặt tên và ghim', exact: true }).click();
      const modal = page.getByRole('dialog', { name: 'Thông tin phiên bản', exact: true });
      await expect(modal).toBeInViewport();
      const name = modal.getByRole('textbox', { name: 'Tên phiên bản' });
      await name.fill('Đ'.repeat(80));
      await modal.getByRole('button', { name: 'Lưu tên phiên bản' }).click();
      await expect(modal.getByRole('status')).toContainText('Đã lưu tên');
      await page.getByRole('button', { name: 'Đóng thông tin phiên bản' }).click();
      await page.getByRole('button', { name: 'Xem toàn trang', exact: true }).click();
      const preview = page.getByRole('dialog', { name: /Bản xem trước/ });
      await expect(preview).toBeInViewport();
      const restore = preview.getByRole('button', { name: 'Khôi phục phiên bản này' });
      await restore.scrollIntoViewIfNeeded();
      await restore.click();
      await page.getByRole('button', { name: 'Hủy khôi phục', exact: true }).scrollIntoViewIfNeeded();
      await page.getByRole('button', { name: 'Hủy khôi phục', exact: true }).click();
      await page.getByRole('button', { name: 'Đóng xem trước' }).click();
      await page.getByRole('button', { name: 'Đóng lịch sử', exact: true }).click();
      await expectViewportFit(page);
    } finally {
      await context.close();
      await rm(profile, { recursive: true, force: true });
    }
  });
}
