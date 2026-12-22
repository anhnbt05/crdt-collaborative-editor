import { expect, test } from '@playwright/test';
import { mockCollaborationUi, uiOwner } from './helpers/collaborationUi';

for (const theme of ['light', 'retro', 'pastel', 'dracula', 'dim', 'sunset']) {
  test(`account disclosure is readable and keyboard accessible in ${theme}`, async ({ page }, testInfo) => {
    await mockCollaborationUi(page, theme);
    await page.goto('/');
    const trigger = page.getByRole('button', { name: `Tài khoản của ${uiOwner.name}` });
    const panel = page.getByRole('region', { name: 'Tài khoản', exact: true });
    const logout = panel.getByRole('button', { name: 'Đăng xuất', exact: true });

    await expect(trigger).toContainText(uiOwner.name);
    await expect(logout).toHaveCount(0);
    await trigger.focus();
    await page.keyboard.press('Enter');
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await expect(panel.getByText(uiOwner.name, { exact: true })).toBeVisible();
    await expect(panel.getByText(uiOwner.email, { exact: true })).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(logout).toBeFocused();
    const color = await logout.evaluate((element) => getComputedStyle(element).color);
    await logout.hover();
    await expect(logout).toHaveCSS('color', color);
    const [red, green, blue] = (color.match(/[\d.]+/g) || []).map(Number);
    expect(red).toBeGreaterThan(green);
    expect(red).toBeGreaterThan(blue);
    await page.screenshot({ path: testInfo.outputPath(`account-${theme}.png`), animations: 'disabled' });

    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await trigger.click();
    await page.getByRole('heading', { name: 'Tài liệu của tôi', exact: true }).click();
    await expect(panel).toHaveCount(0);
    await trigger.click();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(panel).toHaveCount(0);

    for (const width of [375, 320]) {
      await page.setViewportSize({ width, height: 812 });
      await trigger.click();
      await expect(panel).toBeInViewport();
      await expect(logout).toBeInViewport();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`account-${theme}-${width}.png`), animations: 'disabled' });
      await page.keyboard.press('Escape');
    }
  });
}

test('failed sign-out keeps the account visible and allows a retry without duplicate requests', async ({ page }) => {
  await mockCollaborationUi(page, 'light');
  let requests = 0;
  let release = () => {};
  const pending = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/api/auth/sign-out', async (route) => {
    requests++;
    await pending;
    await route.fulfill({ status: 503, json: { error: 'request-failed' } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: `Tài khoản của ${uiOwner.name}` }).click();
  const logout = page.getByRole('region', { name: 'Tài khoản', exact: true }).getByRole('button');
  try {
    await logout.click();
    await expect(logout).toBeDisabled();
    await expect(logout).toHaveText('Đang đăng xuất…');
    await expect.poll(() => requests).toBe(1);
  } finally {
    release();
  }
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(logout).toBeEnabled();
  await expect(logout).toHaveText('Đăng xuất');
  await expect(page.getByRole('button', { name: `Tài khoản của ${uiOwner.name}` })).toBeVisible();
  expect(requests).toBe(1);
});
