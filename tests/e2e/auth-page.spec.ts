import { expect, test } from '@playwright/test';

const themes = ['light', 'retro', 'pastel', 'dracula', 'dim', 'sunset'];
const session = {
  enabled: true,
  account: null,
  features: { managedAuth: true, google: true, email: true, workspace: true },
};

test.beforeEach(async ({ page }) => {
  await page.route('**/api/auth/session', (route) => route.fulfill({ json: session }));
});

for (const theme of themes) {
  test(`login respects ${theme} theme, hover contrast, mobile layout and password visibility`, async ({
    page,
  }) => {
    await page.addInitScript((value) => localStorage.setItem('crdt-editor:theme', value), theme);
    await page.goto('/');
    await expect(
      page.getByRole('heading', { name: 'Chào mừng trở lại', exact: true }),
    ).toBeVisible();
    await expect(page.locator('header .user-pill')).toHaveCount(0);
    await expect(page.locator('header .brand-title, .auth-wordmark, .account-symbol')).toHaveCount(
      0,
    );
    const submit = page.getByRole('button', { name: 'Đăng nhập', exact: true });
    const google = page.getByRole('button', { name: 'Tiếp tục với Google', exact: true });
    expect((await google.boundingBox())!.y).toBeGreaterThan((await submit.boundingBox())!.y);
    await expect
      .poll(() =>
        google.locator('img').evaluate((image) => (image as HTMLImageElement).naturalWidth),
      )
      .toBeGreaterThan(0);
    const colors = async () =>
      submit.evaluate((button) => {
        const style = getComputedStyle(button);
        return { background: style.backgroundColor, color: style.color };
      });
    const before = await colors();
    await submit.hover();
    await page.waitForTimeout(200);
    const after = await colors();
    expect(after.background).not.toBe(before.background);
    expect(after.color).toBe(before.color);
    expect(after.background).not.toBe('rgb(255, 255, 255)');
    await google.hover();
    await expect(google).toBeVisible();
    const dark = ['dracula', 'dim', 'sunset'].includes(theme);
    await expect(google).toHaveCSS('color', dark ? 'rgb(255, 255, 255)' : 'rgb(31, 31, 31)');
    await page.getByLabel('Mật khẩu', { exact: true }).fill('Readable-password-123');
    await page.getByRole('button', { name: 'Hiện mật khẩu', exact: true }).click();
    await expect(page.getByLabel('Mật khẩu', { exact: true })).toHaveAttribute('type', 'text');
    await page.getByRole('button', { name: 'Ẩn mật khẩu', exact: true }).click();
    await expect(page.getByLabel('Mật khẩu', { exact: true })).toHaveAttribute('type', 'password');
    for (const [width, height] of [
      [320, 568],
      [360, 640],
      [375, 812],
      [768, 1024],
      [1024, 768],
      [1280, 600],
      [1280, 720],
      [1366, 768],
      [1440, 900],
    ]) {
      await page.setViewportSize({ width, height });
      await expect(google).toBeVisible();
      await expect
        .poll(
          () =>
            page
              .locator('.app-main')
              .evaluate(
                (main) =>
                  main.scrollWidth <= main.clientWidth + 1 &&
                  main.scrollHeight <= main.clientHeight + 1,
              ),
          { message: `Login must fit ${width}x${height} without scrolling` },
        )
        .toBe(true);
      expect(
        (await page.locator('.auth-switch').boundingBox())!.y +
          (await page.locator('.auth-switch').boundingBox())!.height,
      ).toBeLessThanOrEqual(height);
    }
    await expect(
      page.locator('.auth-eyebrow, .account-eyebrow, .auth-intro-caption, .auth-form-footnote'),
    ).toHaveCount(0);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(page.locator('canvas.auth-ink-canvas')).toBeVisible();
    await expect(submit).toBeEnabled();
    await page.screenshot({ path: test.info().outputPath('login.png'), fullPage: true });
  });
}

test('Google redirect uses a fresh callback and preserves the document invitation context', async ({
  page,
}) => {
  await page.route('**/api/auth/sign-in/social', async (route) => {
    const body = route.request().postDataJSON();
    expect(body.provider).toBe('google');
    expect(body.disableRedirect).toBe(true);
    const callback = new URL(body.callbackURL);
    expect(callback.hash).toBe('');
    expect(callback.searchParams.has('error')).toBe(false);
    expect(callback.searchParams.get('invite')).toBe('synthetic-private-invitation');
    expect(body.errorCallbackURL).toBe(body.callbackURL);
    await route.fulfill({
      json: { url: 'https://accounts.google.com/o/oauth2/v2/auth?state=synthetic-state' },
    });
  });
  await page.route('https://accounts.google.com/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<h1>Google authorization</h1>' }),
  );
  await page.goto('/?error=state_not_found&invite=synthetic-private-invitation');
  await expect(page.getByRole('alert')).toContainText('Phiên đăng nhập Google đã hết hạn');
  await page.getByRole('button', { name: 'Tiếp tục với Google', exact: true }).click();
  await expect(page).toHaveURL(/^https:\/\/accounts\.google\.com\//);
});

test('Google startup errors explain the problem and a retry clears the error', async ({ page }) => {
  let attempt = 0;
  await page.route('**/api/auth/sign-in/social', (route) => {
    attempt++;
    return route.fulfill({
      status: 403,
      json:
        attempt === 1
          ? { code: 'INVALID_ORIGIN', error: 'Forbidden' }
          : { code: 'PROVIDER_NOT_FOUND', message: 'Provider is not configured' },
    });
  });
  await page.goto('/');
  const button = page.getByRole('button', { name: 'Tiếp tục với Google', exact: true });
  await button.click();
  await expect(page.getByRole('alert')).toContainText('Địa chỉ trang hiện tại không được phép');
  await expect(button).toBeEnabled();
  await button.click();
  await expect(page.getByRole('alert')).toContainText('Đăng nhập Google chưa được cấu hình');
  await expect(page.getByRole('alert')).not.toContainText('Không thể thực hiện thao tác.');
});
