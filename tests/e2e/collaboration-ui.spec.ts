import { expect, test, type Locator } from '@playwright/test';
import { mockCollaborationUi, uiDocument } from './helpers/collaborationUi';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { createServer, type ServerRuntime } from '../../server/src/bootstrap/createServer';
import { FileAccessService } from '../../server/src/infrastructure/security/fileAccess';
import { useCollaborationServer } from './helpers/collaboration';
import { baseURL } from './helpers/ports';

let runtime: ServerRuntime;
let directory: string;
let token: string;
test.beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'syncwrite-ui-'));
  const access = new FileAccessService(directory);
  const session = await access.register(
    { email: 'ui@syncwrite.invalid', name: 'UI owner', password: 'synthetic-password' },
    '',
  );
  token = session.token;
  uiDocument.id = await access.create(token);
  runtime = createServer({
    port: 0,
    quiet: true,
    stopOnSignals: false,
    dataDirectory: directory,
    access,
  });
  await runtime.server.listen();
});
test.beforeEach(async ({ context }) => {
  await context.addCookies([{ name: 'syncwrite_session', value: token, url: baseURL }]);
  await useCollaborationServer(context, runtime.server.webSocketURL);
});
test.afterAll(async () => {
  await runtime?.server.destroy();
  if (directory && resolve(directory).startsWith(resolve(tmpdir()) + sep))
    await rm(directory, { recursive: true, force: true });
});

async function contrast(button: Locator) {
  return button.evaluate((element) => {
    const style = getComputedStyle(element);
    const luminance = (value: string) =>
      (value.match(/[\d.]+/g) || [])
        .slice(0, 3)
        .map(Number)
        .map((channel) => {
          const c = channel / 255;
          return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        })
        .reduce((sum, c, index) => sum + c * [0.2126, 0.7152, 0.0722][index], 0);
    const a = luminance(style.color),
      b = luminance(style.backgroundColor);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });
}
for (const theme of ['light', 'retro', 'pastel', 'dracula', 'dim', 'sunset']) {
  test(`workspace, sharing and comments stay readable and fit ${theme}`, async ({
    page,
  }, testInfo) => {
    await mockCollaborationUi(page, theme);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(
      page.getByRole('heading', { name: 'Tài liệu của tôi', exact: true }),
    ).toBeVisible();
    await expect(page.locator('.workspace-document-card')).toHaveCount(3);
    await expect(page.locator('.workspace-eyebrow,.workspace-sidebar-footer p')).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('workspace.png'), fullPage: true });
    const create = page.getByRole('button', { name: 'Tạo tài liệu', exact: true });
    await create.hover();
    await page.waitForTimeout(170);
    expect(await contrast(create)).toBeGreaterThanOrEqual(4.5);
    await page.getByRole('button', { name: `Chia sẻ ${uiDocument.title}`, exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(
      dialog.getByRole('heading', { name: 'Chia sẻ tài liệu', exact: true }),
    ).toBeVisible();
    await expect(dialog.getByText(uiDocument.title, { exact: true })).toBeVisible();
    await expect(dialog.getByLabel('Thông báo cho người nhận')).toBeChecked();
    await dialog.getByLabel('Thêm người qua email').fill('test@syncwrite.invalid');
    const invite = dialog.getByRole('button', { name: 'Mời cộng tác', exact: true });
    await invite.hover();
    await page.waitForTimeout(170);
    expect(await contrast(invite)).toBeGreaterThanOrEqual(4.5);
    await invite.focus();
    expect(await contrast(invite)).toBeGreaterThanOrEqual(4.5);
    await page.screenshot({ path: testInfo.outputPath('sharing.png'), fullPage: true });
    await page.setViewportSize({ width: 320, height: 640 });
    expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(
      true,
    );
    await page.screenshot({ path: testInfo.outputPath('sharing-mobile.png'), fullPage: true });
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('.tiptap-editor')).toBeEditable();
    await page.getByRole('button', { name: 'Nhận xét', exact: true }).click();
    await page.getByRole('textbox', { name: 'Nhận xét', exact: true }).fill('Một nhận xét mới');
    const send = page.getByRole('button', { name: 'Gửi nhận xét', exact: true });
    await send.hover();
    await page.waitForTimeout(170);
    expect(await contrast(send)).toBeGreaterThanOrEqual(4.5);
    expect(
      await page
        .getByRole('dialog')
        .evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
    ).toBe(true);
    const bounds = await send.boundingBox();
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(640);
    await page.screenshot({ path: testInfo.outputPath('comments-mobile.png'), fullPage: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.screenshot({ path: testInfo.outputPath('comments.png'), fullPage: true });
  });
}

test('sharing retains opt-out, copies invite links with feedback and keeps restricted access explicit', async ({
  page,
  context,
}) => {
  const state = await mockCollaborationUi(page, 'light');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  await page.getByRole('button', { name: `Chia sẻ ${uiDocument.title}`, exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Thêm người qua email').fill('new@syncwrite.invalid');
  await dialog.getByLabel('Quyền người nhận').selectOption('editor');
  await dialog.getByLabel('Thông báo cho người nhận').uncheck();
  await dialog.getByRole('button', { name: 'Mời cộng tác', exact: true }).click();
  await expect(dialog.getByLabel('Liên kết lời mời')).toBeVisible();
  expect(state.changes).toContainEqual({
    email: 'new@syncwrite.invalid',
    role: 'editor',
    notify: false,
  });
  await expect(dialog.getByLabel('Thêm người qua email')).toBeEmpty();
  await dialog.getByRole('button', { name: 'Sao chép lời mời', exact: true }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(
    '#invite=synthetic-private-invitation',
  );
  await expect(dialog.getByText('Đã sao chép', { exact: true })).toBeVisible();
  await dialog.getByLabel('Quyền truy cập chung').selectOption('viewer');
  expect(state.changes).toContainEqual({ linkRole: 'viewer' });
  await dialog.getByLabel('Quyền truy cập chung').selectOption('');
  await expect(dialog.getByText('Chỉ người được cấp quyền mới có thể mở tài liệu.')).toBeVisible();
});

test('failed comments preserve the draft and Ctrl+Enter sends it once on retry', async ({
  page,
}) => {
  const state = await mockCollaborationUi(page, 'dracula');
  await page.goto(`/?doc=${uiDocument.id}`);
  await expect(page.locator('.tiptap-editor')).toBeEditable();
  await page.getByRole('button', { name: 'Nhận xét', exact: true }).click();
  const input = page.getByRole('textbox', { name: 'Nhận xét', exact: true });
  await input.fill('Giữ lại nội dung khi mất kết nối');
  state.failComment(true);
  await page.getByRole('button', { name: 'Gửi nhận xét', exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(input).toHaveValue('Giữ lại nội dung khi mất kết nối');
  state.failComment(false);
  await input.press('Control+Enter');
  await expect(input).toBeEmpty();
  await expect(page.locator('.comment-entry')).toHaveCount(3);
});

for (const action of ['Chấp nhận', 'Từ chối']) {
  test(`invitation inbox replaces notifications and updates its badge after ${action}`, async ({ page }) => {
    await mockCollaborationUi(page, 'light');
    await page.goto('/');
    const navigation = page.getByRole('navigation', { name: 'Workspace', exact: true });
    const invitations = navigation.getByRole('button', { name: /^Lời mời/ });
    await expect(navigation.getByRole('button', { name: /^Thông báo/ })).toHaveCount(0);
    await expect(invitations.locator('.workspace-count')).toHaveText('1');
    await invitations.click();
    const inbox = page.getByRole('region', { name: 'Lời mời', exact: true });
    await expect(inbox.getByRole('heading', { name: 'Ghi chú buổi họp' })).toBeVisible();
    await expect(inbox.getByText('Minh Trần mời bạn cộng tác')).toBeVisible();
    await inbox.getByRole('button', { name: action, exact: true }).click();
    await expect(inbox.getByRole('heading', { name: 'Chưa có lời mời mới' })).toBeVisible();
    await expect(invitations.locator('.workspace-count')).toHaveCount(0);
  });
}

test('viewers can read comments and copy links without invitation or write controls', async ({
  page,
}) => {
  await mockCollaborationUi(page, 'light', 'viewer');
  await page.goto(`/?doc=${uiDocument.id}`);
  await page.getByRole('button', { name: 'Chia sẻ tài liệu', exact: true }).click();
  await expect(page.getByLabel('Thêm người qua email')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Sao chép liên kết', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Nhận xét', exact: true }).click();
  await expect(page.locator('.comment-entry')).toHaveCount(2);
  await expect(page.getByRole('textbox', { name: 'Nhận xét', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Gửi nhận xét', exact: true })).toHaveCount(0);
});
