import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { createApplication } from '../../server/src/bootstrap/createApplication';
import { connectDatabase } from '../../server/src/infrastructure/database/connection';
import { documentStorageKey } from '../../server/src/infrastructure/persistence/documentStorageKey';
import type { MailMessage } from '../../server/src/application/ports/mail';
import { baseURL } from './helpers/ports';
import { useCollaborationServer } from './helpers/collaboration';

test('verified onboarding, personal workspace, appearance, invitations and owner deletion', async ({
  page,
}) => {
  test.skip(!process.env.TEST_DATABASE_URL, 'Requires the isolated SQL test database');
  test.setTimeout(90_000);
  const email = `browser-${randomUUID()}@syncwrite.invalid`;
  const recipient = `recipient-${randomUUID()}@syncwrite.invalid`;
  const directory = await mkdtemp(join(tmpdir(), 'syncwrite-workspace-browser-'));
  const mailbox: MailMessage[] = [];
  const runtime = await createApplication(
    {
      port: 0,
      dataDirectory: directory,
      quiet: true,
      stopOnSignals: false,
      security: { allowedOrigins: [baseURL] },
    },
    {
      DATABASE_URL: process.env.TEST_DATABASE_URL,
      BETTER_AUTH_URL: baseURL,
      BETTER_AUTH_SECRET: `synthetic-browser-only-${randomUUID()}-${randomUUID()}`,
    },
    {
      async send(message) {
        mailbox.push(message);
      },
    },
  );
  await runtime.server.listen();
  try {
    await useCollaborationServer(page.context(), runtime.server.webSocketURL);
    await page.context().route(
      (url) => url.pathname.startsWith('/api/'),
      async (route) => {
        const url = new URL(route.request().url());
        const response = await route.fetch({
          url: runtime.server.httpURL + url.pathname + url.search,
        });
        await route.fulfill({ response });
      },
    );
    await page.goto('/');
    await page.getByRole('button', { name: 'Tạo tài khoản mới', exact: true }).click();
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Tên hiển thị', { exact: true }).fill('Người viết thử');
    await page.getByLabel('Mật khẩu', { exact: true }).fill('Browser-password-123');
    await page.getByRole('button', { name: 'Tạo tài khoản', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Kiểm tra email', exact: true })).toBeVisible();
    await expect(page.locator('.account-description')).toContainText(email);
    await expect(async () => {
      await runtime.mail.flush();
      expect(mailbox.some((m) => m.to === email)).toBe(true);
    }).toPass({ timeout: 10_000 });
    const confirmation = mailbox
      .find((m) => m.to === email)!
      .html.match(/href="([^"]+)"/)![1]
      .replaceAll('&amp;', '&');
    await page.goto(confirmation);
    await page.getByRole('button', { name: 'Xác nhận email', exact: true }).click();
    await expect(page.getByText('Email đã được xác nhận. Bạn có thể đăng nhập.')).toBeVisible();
    await page.getByLabel('Email hoặc username', { exact: true }).fill(email);
    await page.getByLabel('Mật khẩu', { exact: true }).fill('Browser-password-123');
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await expect(
      page.getByRole('heading', { name: 'Tài liệu của tôi', exact: true }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Tạo tài liệu', exact: true }).click();
    await page.getByLabel('Tên tài liệu mới').fill('Trang viết đầu tiên');
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Tạo tài liệu', exact: true })
      .click();
    await expect(page.locator('.tiptap-editor')).toBeEditable();
    await page.locator('.tiptap-editor').fill('Nội dung được bảo vệ bởi tài khoản đã xác minh.');
    await expect(page.locator('.sync-badge')).toHaveText('Đã đồng bộ');
    const cookie = (await page.context().cookies())
      .map((entry) => `${entry.name}=${entry.value}`)
      .join('; ');
    const owner = (await runtime.access.account(cookie))!;
    const documentId = new URL(page.url()).searchParams.get('doc')!;
    const commentPrefix = randomUUID();
    await runtime.db.$client.query(
      `insert into syncwrite.comments(id,document_id,author,author_user_id,text,created_at)
      select $1||g::text,$2,'Browser author',$3,'Comment '||g::text,now()+g*interval '1 microsecond'
      from generate_series(1,55) g`,
      [commentPrefix, documentId, owner.id],
    );
    await page.getByRole('button', { name: 'Nhận xét', exact: true }).click();
    await expect(page.getByText('Comment 55', { exact: true })).toBeVisible();
    await expect(page.getByText('Comment 1', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Xem nhận xét cũ hơn', exact: true }).click();
    await expect(page.getByText('Comment 1', { exact: true })).toBeVisible();
    await page.getByRole('textbox', { name: 'Nhận xét', exact: true }).fill('A new paged comment');
    await page.getByRole('button', { name: 'Gửi nhận xét', exact: true }).click();
    await expect(page.getByText('A new paged comment', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Đóng', exact: true }).click();
    await page.getByRole('button', { name: 'Trang bắt đầu SyncWrite' }).click();
    await expect(
      page.getByRole('button', { name: 'Mở Trang viết đầu tiên', exact: true }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Chia sẻ Trang viết đầu tiên', exact: true }).click();
    await page.getByLabel('Thêm người qua email').fill(recipient);
    await expect(page.getByLabel('Thông báo cho người nhận')).toBeChecked();
    await page.getByRole('button', { name: 'Mời cộng tác', exact: true }).click();
    await expect(page.getByLabel('Liên kết lời mời')).toHaveValue(/#invite=/);
    await page.getByRole('button', { name: 'Đóng', exact: true }).click();
    await expect(async () => {
      await runtime.mail.flush();
      expect(mailbox.some((m) => m.to === recipient)).toBe(true);
    }).toPass({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Trang bắt đầu SyncWrite' }).click();
    await page.getByRole('button', { name: 'Cài đặt workspace', exact: true }).click();
    const invitationEmail = mailbox.find((message) => message.to === recipient)!;
    expect(invitationEmail.html).toContain('Mở lời mời');
    expect(invitationEmail.text).toContain('Trang viết đầu tiên');
    expect(invitationEmail.text).toContain('Người xem');
    expect(invitationEmail.text).toContain(recipient);
    await page.clock.install();
    await page.getByLabel('Tên workspace').fill('Góc viết của tôi');
    await page.getByRole('button', { name: 'Dracula', exact: true }).click();
    await page.getByRole('button', { name: 'Oải hương', exact: true }).click();
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aHHsAAAAASUVORK5CYII=', 'base64');
    const uploaded = page.waitForResponse(response =>
      new URL(response.url()).pathname === '/api/workspace/background'
      && response.request().method() === 'POST');
    await page.locator('.background-upload input').setInputFiles({ name: 'workspace.png', mimeType: 'image/png', buffer: png });
    const { src: backgroundUrl } = await (await uploaded).json() as { src: string };
    await expect(page.locator('.workspace-background-preview')).toHaveCSS('background-image', /\/api\/workspace\/background\//);
    await page.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click();
    const settings = page.locator('.workspace-settings');
    const feedback = page.getByRole('status').filter({ hasText: 'Đã lưu workspace của bạn.' });
    await expect(feedback).toBeVisible();
    await expect(feedback.locator('.feedback-message-timer')).toHaveCSS('animation-duration', '5s');
    const settingsBounds = (await settings.boundingBox())!;
    const feedbackBounds = (await feedback.boundingBox())!;
    expect(settingsBounds.width).toBeGreaterThan(760);
    expect(settingsBounds.x).toBeCloseTo(feedbackBounds.x, 0);
    expect(settingsBounds.width).toBeCloseTo(feedbackBounds.width, 0);
    await page.clock.fastForward(3000);
    await page.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click();
    await expect(feedback).toBeVisible();
    await page.clock.fastForward(3000);
    await expect(feedback).toBeVisible();
    await page.clock.fastForward(2100);
    await expect(feedback).toHaveCount(0);
    await expect(page.locator('.workspace-home')).toHaveClass(/workspace-bg-lavender/);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dracula');
    await expect(page.getByText('Góc viết của tôi', { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.locator('.workspace-home')).toHaveClass(/workspace-bg-lavender/);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dracula');
    await page.setViewportSize({ width: 390, height: 844 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      .toBe(true);
    await page.screenshot({ path: test.info().outputPath('workspace-mobile.png'), fullPage: true });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.getByRole('button', { name: 'Tài liệu của tôi', exact: true }).click();
    await page.screenshot({
      path: test.info().outputPath('workspace-desktop.png'),
      fullPage: true,
    });
    await page.getByRole('button', { name: 'Xóa Trang viết đầu tiên', exact: true }).click();
    await page.getByRole('button', { name: 'Xóa tài liệu', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Bắt đầu từ một trang trắng' })).toBeVisible();
    const workspaceId = await runtime.workspace.workspaceId(cookie);
    const records = Array.from({ length: 27 }, (_, index) => {
      const id = randomUUID();
      return {
        id,
        storage_key: documentStorageKey(id),
        title: `Paged ${String(index + 1).padStart(2, '0')}`,
      };
    });
    await runtime.db.$client.query(
      `insert into syncwrite.documents(id,storage_key,title,owner_id,workspace_id)
      select d.id,d.storage_key,d.title,$2,$3 from jsonb_to_recordset($1::jsonb) as d(id text,storage_key text,title text)`,
      [JSON.stringify(records), owner.id, workspaceId],
    );
    await page.reload();
    await page.getByLabel('Sắp xếp tài liệu').selectOption('name');
    await expect(page.locator('.workspace-document-card')).toHaveCount(20);
    await expect(page.getByRole('button', { name: 'Mở Paged 01', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Trang sau', exact: true }).click();
    await expect(page.locator('.workspace-document-card')).toHaveCount(7);
    await expect(page.getByRole('button', { name: 'Mở Paged 21', exact: true })).toBeVisible();
    await page.getByLabel('Tìm tài liệu').fill('Paged 03');
    await expect(page.locator('.workspace-document-card')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Mở Paged 03', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Tài khoản của Người viết thử', exact: true }).click();
    await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
    const signedOutImage = await page.evaluate(async path => (await fetch(path, { cache: 'no-store' })).status, backgroundUrl);
    expect(signedOutImage).toBe(401);
    await page.getByLabel('Email hoặc username', { exact: true }).fill(email);
    await page.getByLabel('Mật khẩu', { exact: true }).fill('Browser-password-123');
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Tài liệu của tôi', exact: true })).toBeVisible();
    await expect(page.locator('.workspace-home')).toHaveCSS('background-image', `url("${new URL(backgroundUrl, baseURL).href}")`);
    const restoredImage = await page.evaluate(async path => {
      const response = await fetch(path);
      return { status: response.status, bytes: [...new Uint8Array(await response.arrayBuffer())] };
    }, backgroundUrl);
    expect(restoredImage.status).toBe(200);
    expect(Buffer.from(restoredImage.bytes)).toEqual(png);
  } finally {
    await runtime.server.destroy();
    const { pool } = connectDatabase(process.env.TEST_DATABASE_URL!);
    try {
      await pool.query('delete from syncwrite.email_outbox where recipient = any($1::text[])', [
        [email, recipient],
      ]);
      await pool.query(
        'delete from syncwrite.documents where owner_id in (select id from syncwrite.users where email = $1)',
        [email],
      );
      await pool.query('delete from syncwrite.users where email = $1', [email]);
    } finally {
      await pool.end();
      if (!resolve(directory).startsWith(resolve(tmpdir()) + sep))
        throw new Error('Unsafe test cleanup target');
      await rm(directory, { recursive: true, force: true });
    }
  }
});
