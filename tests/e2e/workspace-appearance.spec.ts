import { expect, test, type Page } from '@playwright/test';
import { mockCollaborationUi, uiOwner } from './helpers/collaborationUi';

test.use({ serviceWorkers: 'block' });

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aHHsAAAAASUVORK5CYII=', 'base64');
const imageUrl = `/api/workspace/background/${'a'.repeat(64)}/${'b'.repeat(64)}.png`;

async function openSettings(page: Page) {
  await page.route('**/api/auth/session', route => route.fulfill({ json: {
    enabled: true, account: uiOwner,
    features: { managedAuth: true, workspace: true, email: true, google: true, ai: true },
  } }));
  await page.goto(process.env.WORKSPACE_APPEARANCE_ORIGIN || '/');
  await page.getByRole('button', { name: 'Cài đặt workspace', exact: true }).click();
}

test('a late image upload cannot replace a newer preset selection', async ({ page }) => {
  await mockCollaborationUi(page, 'light');
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route(url => url.pathname === '/api/workspace/background', async route => {
    await held;
    await route.fulfill({ json: { src: imageUrl } }).catch(() => {});
  });
  await page.route('**/api/workspace/background/**', route => route.fulfill({ contentType: 'image/png', body: png }));
  await openSettings(page);
  await page.locator('.background-upload input').setInputFiles({ name: 'background.png', mimeType: 'image/png', buffer: png });
  await expect(page.getByText('Đang tải ảnh…', { exact: true })).toBeVisible();
  await expect(page.locator('.workspace-background-preview')).toHaveCSS('background-image', /^url\("blob:/);
  await page.getByRole('button', { name: 'Oải hương', exact: true }).click();
  release();
  await expect(page.getByText('Tải ảnh nền của bạn', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Oải hương', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.workspace-background-preview')).not.toHaveCSS('background-image', /\/api\/workspace\/background\//);
});

test('saving appearance applies the acknowledged result without waiting for another read', async ({ page }) => {
  await mockCollaborationUi(page, 'light');
  let saved = false;
  const revisions: number[] = [];
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route(url => url.pathname === '/api/workspace', async route => {
    if (route.request().method() === 'POST') {
      saved = true;
      revisions.push(route.request().postDataJSON().revision);
    }
    else if (saved) await held;
    await route.fallback().catch(() => {});
  });
  await openSettings(page);
  await page.getByRole('button', { name: 'Oải hương', exact: true }).click();
  try {
    await page.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click();
    await expect(page.locator('.workspace-home')).toHaveClass(/workspace-bg-lavender/);
    await expect(page.getByRole('button', { name: 'Đang lưu…', exact: true })).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: 'Đã lưu workspace của bạn.' })).toBeVisible();
    await page.getByRole('button', { name: 'Đại dương', exact: true }).click();
    await page.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click();
    await expect(page.locator('.workspace-home')).toHaveClass(/workspace-bg-ocean/);
    expect(revisions).toEqual([0, 1]);
  } finally { release(); }
});

test('refreshing saved preferences preserves an unfinished draft until undo', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockCollaborationUi(page, 'dracula');
  let reads = 0;
  await page.route(url => url.pathname === '/api/workspace', route => {
    const refreshed = reads++ > 0;
    return route.fulfill({ json: {
      workspace: {
        id: 'workspace-ui', name: refreshed ? 'Tên từ thiết bị khác' : 'Workspace ban đầu',
        theme: 'dracula', background: 'default', backgroundImage: null, revision: refreshed ? 1 : 0,
      },
      documents: [], invitations: [],
    } });
  });
  await page.clock.install();
  await openSettings(page);
  await page.getByLabel('Tên workspace', { exact: true }).fill('Bản đang chỉnh sửa');
  await page.getByRole('button', { name: 'Oải hương', exact: true }).click();
  const refresh = page.waitForResponse(response => new URL(response.url()).pathname === '/api/workspace');
  await page.clock.fastForward(61_000);
  await refresh;
  await expect(page.getByLabel('Tên workspace', { exact: true })).toHaveValue('Bản đang chỉnh sửa');
  await expect(page.getByRole('button', { name: 'Oải hương', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Hoàn tác', exact: true }).click();
  await expect(page.getByLabel('Tên workspace', { exact: true })).toHaveValue('Tên từ thiết bị khác');
  await expect(page.getByRole('button', { name: 'Mặc định', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const save = page.getByRole('button', { name: 'Lưu thay đổi', exact: true });
  await save.scrollIntoViewIfNeeded();
  expect(await save.evaluate(button => {
    const box = button.getBoundingClientRect();
    return button.contains(document.elementFromPoint(box.right - 4, box.bottom - 4));
  })).toBe(true);
  await page.screenshot({ path: test.info().outputPath('appearance-mobile.png'), fullPage: true });
});
