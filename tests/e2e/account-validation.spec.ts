import { expect, test, type Locator } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/api/auth/session', (route) =>
    route.fulfill({
      json: {
        enabled: true,
        account: null,
        features: { managedAuth: true, google: true, email: true, workspace: true },
      },
    }),
  );
});

const feedback = (input: Locator) => input.locator('..').locator('..').locator('small');

for (const theme of ['light', 'retro', 'pastel', 'dracula', 'dim', 'sunset']) {
  test(`live errors have red borders and accessible notes in ${theme}`, async ({
    page,
  }, testInfo) => {
    let attempts = 0;
    page.on('request', (request) => {
      if (new URL(request.url()).pathname.startsWith('/api/auth/sign-in/')) attempts++;
    });
    await page.addInitScript((value) => localStorage.setItem('crdt-editor:theme', value), theme);
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto('/');
    const identifier = page.getByLabel('Email hoặc username', { exact: true });
    const password = page.getByLabel('Mật khẩu', { exact: true });
    await expect(identifier).not.toHaveAttribute('aria-invalid', 'true');
    await expect(feedback(identifier)).toHaveCount(0);
    await expect(feedback(password)).toHaveCount(0);
    await identifier.fill('ab');
    await expect(identifier).toHaveAttribute('aria-invalid', 'true');
    await expect(feedback(identifier)).toContainText('ít nhất 3');
    const errorColor = await feedback(identifier).evaluate(
      (element) => getComputedStyle(element).color,
    );
    await expect
      .poll(() => identifier.evaluate((element) => getComputedStyle(element).borderColor))
      .toBe(errorColor);
    await expect
      .poll(() => identifier.evaluate((element) => getComputedStyle(element).outlineColor))
      .toBe(errorColor);
    const channels = errorColor.match(/\d+/g)!.slice(0, 3).map(Number);
    expect(channels[0]).toBeGreaterThan(channels[1]);
    expect(channels[0]).toBeGreaterThan(channels[2]);
    await expect(identifier).toHaveAttribute(
      'aria-describedby',
      (await feedback(identifier).getAttribute('id')) as string,
    );
    await identifier.fill('writer@');
    await expect(feedback(identifier)).toContainText('email hợp lệ');
    await password.focus();
    await password.press('Tab');
    await expect(password).toHaveAttribute('aria-invalid', 'true');
    await expect(feedback(password)).toHaveText('Vui lòng nhập mật khẩu.');
    await expect
      .poll(() =>
        page
          .locator('.app-main')
          .evaluate(
            (element) =>
              element.scrollWidth <= element.clientWidth + 1 &&
              element.scrollHeight <= element.clientHeight + 1,
          ),
      )
      .toBe(true);
    await page.screenshot({ path: testInfo.outputPath('live-errors.png'), fullPage: true });
    await identifier.fill(' Writer_01 ');
    await password.fill('a');
    await expect(identifier).not.toHaveAttribute('aria-invalid', 'true');
    await expect(password).not.toHaveAttribute('aria-invalid', 'true');
    await expect(feedback(identifier)).toHaveCount(0);
    expect(attempts).toBe(0);
  });
}

for (const path of ['/', '/admin']) {
  test(`invalid submit focuses the first field and corrected input reaches the server at ${path}`, async ({
    page,
  }) => {
    const attempts: object[] = [];
    await page.route('**/api/auth/sign-in/username', (route) => {
      attempts.push(route.request().postDataJSON());
      return route.fulfill({ status: 401, json: { code: 'INVALID_USERNAME_OR_PASSWORD' } });
    });
    await page.goto(path);
    const identifier = page.getByLabel('Email hoặc username', { exact: true });
    const password = page.getByLabel('Mật khẩu', { exact: true });
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await expect(identifier).toBeFocused();
    await expect(identifier).toHaveAttribute('aria-invalid', 'true');
    await expect(password).toHaveAttribute('aria-invalid', 'true');
    expect(attempts).toEqual([]);
    await identifier.fill(' writer_01 ');
    await password.fill('Synthetic-password-123');
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText(
      'Tên đăng nhập hoặc mật khẩu không chính xác',
    );
    expect(attempts).toEqual([{ username: 'writer_01', password: 'Synthetic-password-123' }]);
    await password.fill('Corrected-password-123');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(password).toHaveValue('Corrected-password-123');
  });
}

test('registration validates email, display name and new-password length before sending', async ({
  page,
}) => {
  const attempts: object[] = [];
  await page.route('**/api/auth/sign-up/email', (route) => {
    attempts.push(route.request().postDataJSON());
    return route.fulfill({ json: {} });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Tạo tài khoản mới', exact: true }).click();
  const email = page.getByLabel('Email', { exact: true });
  const name = page.getByLabel('Tên hiển thị', { exact: true });
  const password = page.getByLabel('Mật khẩu', { exact: true });
  await expect(password).not.toHaveAttribute('aria-invalid', 'true');
  await expect(feedback(password)).toContainText('8–256');
  await expect(feedback(password)).not.toContainText(';');
  await email.fill('writer@');
  await name.fill(' ');
  await password.fill('short');
  for (const input of [email, name, password])
    await expect(input).toHaveAttribute('aria-invalid', 'true');
  await expect(feedback(password)).toHaveText('Mật khẩu cần ít nhất 8 ký tự.');
  await page.getByRole('button', { name: 'Tạo tài khoản', exact: true }).click();
  await expect(email).toBeFocused();
  expect(attempts).toEqual([]);
  await email.fill('writer@example.com');
  await name.fill('Người viết');
  await password.fill('Test1234');
  for (const input of [email, name, password])
    await expect(input).not.toHaveAttribute('aria-invalid', 'true');
  await page.getByRole('button', { name: 'Tạo tài khoản', exact: true }).click();
  await expect(page.getByText(/Email xác nhận đã được gửi đến/)).toBeVisible();
  expect(attempts).toEqual([
    { email: 'writer@example.com', name: 'Người viết', password: 'Test1234' },
  ]);
});

test('recovery and reset use the same inline feedback and clear errors when switching modes', async ({
  page,
}) => {
  await page.route('**/api/auth/reset-password', (route) => route.fulfill({ json: {} }));
  await page.goto('/');
  await page.getByRole('button', { name: 'Quên mật khẩu?', exact: true }).click();
  const email = page.getByLabel('Email', { exact: true });
  await email.fill('writer');
  await expect(email).toHaveAttribute('aria-invalid', 'true');
  await page.getByRole('button', { name: 'Về đăng nhập', exact: true }).click();
  await expect(page.getByLabel('Email hoặc username', { exact: true })).not.toHaveAttribute(
    'aria-invalid',
    'true',
  );
  await page.goto('/#reset=synthetic-token');
  const password = page.getByLabel('Mật khẩu mới', { exact: true });
  await password.fill('short');
  await expect(password).toHaveAttribute('aria-invalid', 'true');
  await password.fill('Test1234');
  await expect(password).not.toHaveAttribute('aria-invalid', 'true');
  await page.getByRole('button', { name: 'Lưu mật khẩu mới', exact: true }).click();
  await expect(page.getByText('Đã cập nhật mật khẩu. Hãy đăng nhập lại.')).toBeVisible();
});
