import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type ServerRuntime } from '../../server/src/bootstrap/createServer';
import { CURRENT_CONTRACT } from '../../shared/compatibility';
import { downloadBackup } from './helpers/history';
import { pasteImage } from './helpers/pasteImage';
import { useCollaborationServer } from './helpers/collaboration';

async function register(page: Page, email: string, name: string) {
  await page.getByRole('button', { name: 'Tạo tài khoản mới' }).click();
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Tên hiển thị', { exact: true }).fill(name);
  await page.getByLabel('Mật khẩu', { exact: true }).fill('a');
  await page.getByRole('button', { name: 'Tạo tài khoản', exact: true }).click();
}

async function attachProtectedContext(context: BrowserContext, server: ServerRuntime['server']) {
  await useCollaborationServer(context, server.webSocketURL);
  await context.route(
    (url) => url.pathname.startsWith('/api/'),
    async (route) => {
      const source = new URL(route.request().url());
      const response = await route.fetch({
        url: `${server.httpURL}${source.pathname}${source.search}`,
      });
      await route.fulfill({ response });
    },
  );
}

test('account signup, private documents, invitation, viewer/editor changes and public link', async ({
  browser,
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), 'syncwrite-e2e-access-'));
  const { server } = createServer({
    port: 0,
    quiet: true,
    stopOnSignals: false,
    dataDirectory: directory,
  });
  await server.listen();
  const collaborator = await browser.newContext();
  const guest = await browser.newContext();
  try {
    await Promise.all([
      attachProtectedContext(page.context(), server),
      attachProtectedContext(collaborator, server),
      attachProtectedContext(guest, server),
    ]);
    await page.goto('/');
    await register(page, 'owner@example.com', 'Owner');
    await page.getByLabel('Tên tài liệu mới').fill('Tài liệu giới hạn');
    await page.getByRole('button', { name: 'Tạo tài liệu', exact: true }).click();
    const ownerEditor = page.locator('.tiptap-editor');
    await expect(ownerEditor).toBeEditable();
    await page.getByRole('button', { name: 'Tạm ngắt đồng bộ' }).click();
    await ownerEditor.fill('Nội dung riêng tư');
    await expect(page.locator('.local-save-status')).toHaveText('Đã lưu trên thiết bị');
    await page.getByRole('button', { name: 'Tiếp tục đồng bộ' }).click();
    await expect(page.locator('.sync-badge')).toHaveText('Đã đồng bộ');
    await pasteImage(page);
    await expect(ownerEditor.locator('.document-image img')).toBeVisible();
    await expect(page.locator('.sync-badge')).toHaveText('Đã đồng bộ');
    const link = page.url();

    const peer = await collaborator.newPage();
    await peer.goto(link);
    await expect(peer.getByRole('alert')).toContainText('chưa có quyền');
    await expect(peer.locator('.tiptap-editor')).toHaveCount(0);
    await register(peer, 'collaborator@example.com', 'Collaborator');
    await expect(peer.getByRole('alert')).toContainText('chưa có quyền');

    await page.getByRole('button', { name: 'Chia sẻ tài liệu' }).click();
    await page.getByLabel('Thêm người qua email').fill('collaborator@example.com');
    await page.getByLabel('Quyền người nhận').selectOption('commenter');
    await page.getByRole('button', { name: 'Mời cộng tác', exact: true }).click();
    const invitation = await page.getByLabel('Liên kết lời mời').inputValue();
    await expect(page.getByText('Đang chờ xác nhận', { exact: false })).toBeVisible();
    await peer.goto(invitation);
    const peerEditor = peer.locator('.tiptap-editor');
    await expect(peerEditor).toContainText('Nội dung riêng tư');
    await expect(peerEditor).not.toBeEditable();
    await expect(peerEditor.locator('.image-resize')).toHaveCount(0);
    await expect
      .poll(() =>
        peerEditor
          .locator('.document-image img')
          .evaluate((image) => (image as HTMLImageElement).naturalWidth),
      )
      .toBeGreaterThan(0);
    await peer.getByRole('button', { name: 'Nhận xét', exact: true }).click();
    await peer
      .getByRole('textbox', { name: 'Nhận xét', exact: true })
      .fill('Nhận xét của collaborator');
    await peer.getByRole('button', { name: 'Gửi nhận xét' }).click();
    await expect(peer.getByText('Nhận xét của collaborator')).toBeVisible();
    await peer.getByRole('button', { name: 'Đóng', exact: true }).click();

    const permission = page.getByLabel('Quyền của collaborator@example.com');
    await expect(permission).toHaveValue('commenter');
    await permission.selectOption('editor');
    await expect(peerEditor).toBeEditable();
    await peerEditor.fill('Nội dung cập nhật');
    await expect(ownerEditor).toContainText('Nội dung cập nhật');
    await permission.selectOption('');
    await expect(peer.getByRole('alert')).toContainText('chưa có quyền');
    await expect(peerEditor).toHaveCount(0);

    const general = page.getByLabel('Quyền truy cập chung');
    await general.selectOption('viewer');
    const anonymous = await guest.newPage();
    await anonymous.goto(link);
    await expect(anonymous.locator('.tiptap-editor')).toContainText('Nội dung cập nhật');
    await expect(anonymous.locator('.tiptap-editor')).not.toBeEditable();
    await general.selectOption('');
    await expect(anonymous.getByRole('alert')).toContainText('chưa có quyền');
    await page.getByRole('button', { name: 'Đóng', exact: true }).click();
    await page.getByRole('button', { name: 'Tài khoản của Owner', exact: true }).click();
    await page.getByRole('button', { name: 'Đăng xuất' }).click();
    await expect(page.locator('.tiptap-editor')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Chào mừng trở lại' })).toBeVisible();
    await page.getByLabel('Email hoặc username', { exact: true }).fill('owner@example.com');
    await page.getByLabel('Mật khẩu', { exact: true }).fill('a');
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await expect(ownerEditor).toBeEditable();
  } finally {
    await Promise.all([collaborator.close(), guest.close(), page.close()]);
    await server.destroy();
    await rm(directory, { recursive: true, force: true });
  }
});

test('an authenticated offline draft is quarantined when the server restores another generation', async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), 'syncwrite-e2e-access-restore-'));
  const { server } = createServer({
    port: 0,
    quiet: true,
    stopOnSignals: false,
    dataDirectory: directory,
  });
  await server.listen();
  try {
    await attachProtectedContext(page.context(), server);
    await page.goto('/');
    await register(page, 'owner@example.com', 'Owner');
    await page.getByLabel('Tên tài liệu mới').fill('Restore with account');
    await page.getByRole('button', { name: 'Tạo tài liệu', exact: true }).click();
    const editor = page.locator('.tiptap-editor');
    await expect(editor).toBeEditable();
    await editor.fill('Original');
    await expect(page.locator('.sync-badge')).toHaveText('Đã đồng bộ');
    const doc = new URL(page.url()).searchParams.get('doc')!;
    const entries = () =>
      page.evaluate(async (name) => (await fetch(`/api/history?doc=${name}`)).json(), doc);
    await expect.poll(async () => (await entries()).length, { timeout: 10000 }).toBeGreaterThan(0);
    const id = (await entries())[0].id;
    await editor.fill('Live before restore');
    await expect(page.locator('.sync-badge')).toHaveText('Đã đồng bộ');
    await page.getByRole('button', { name: 'Tạm ngắt đồng bộ' }).click();
    await editor.fill('Unsynced private draft');
    await expect(page.locator('.local-save-status')).toHaveText('Đã lưu trên thiết bị');
    const restored = await page.evaluate(
      async ({ doc, id, contract }) => {
        const preview = await (await fetch(`/api/history/preview?doc=${doc}&id=${id}`)).json();
        const response = await fetch('/api/history/restore', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ docName: doc, id, contract, precondition: preview.precondition }),
        });
        return response.status;
      },
      { doc, id, contract: CURRENT_CONTRACT },
    );
    expect(restored).toBe(200);
    await page.getByRole('button', { name: 'Tiếp tục đồng bộ' }).click();
    await expect(page.getByRole('heading', { name: 'Tài liệu đã được khôi phục' })).toBeVisible();
    expect(await downloadBackup(page)).toContain('Unsynced private draft');
    await page.getByRole('button', { name: 'Mở bản trên máy chủ' }).click();
    await expect(editor).toHaveText('Original');
    await expect(page.locator('.sync-badge')).toHaveText('Đã đồng bộ');
  } finally {
    await page.close();
    await server.destroy();
    await rm(directory, { recursive: true, force: true });
  }
});
