import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer, type ServerRuntime } from '../../server/src/createServer';
import { startOidcProvider } from '../fixtures/oidc';
import { createServer as createHttpServer, request as proxyRequest, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

let runtime: ServerRuntime;
let directory: string;
let provider: Awaited<ReturnType<typeof startOidcProvider>>;
let proxy: Server;
let origin: string;

test.beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'crdt-access-browser-'));
  provider = await startOidcProvider();
  proxy = createHttpServer((request, response) => {
    const destination = request.url?.startsWith('/api/') ? runtime.server.httpURL : 'http://127.0.0.1:5173';
    const upstream = proxyRequest(new URL(request.url ?? '/', destination), { method: request.method, headers: request.headers }, (result) => {
      response.writeHead(result.statusCode ?? 502, result.headers);
      result.pipe(response);
    });
    upstream.on('error', () => response.writeHead(502).end());
    request.pipe(upstream);
  });
  await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + (proxy.address() as AddressInfo).port;
  runtime = createServer({ port: 0, dataDirectory: directory, quiet: true, stopOnSignals: false,
    auth: { issuer: provider.issuer, clientId: 'test-client', redirectUri: origin + '/api/auth/callback' } });
  runtime.server.configure({ debounce: 20, maxDebounce: 50, unloadImmediately: false });
  await runtime.server.listen();
});
test.afterAll(async () => {
  await runtime?.server.destroy();
  await provider?.close();
  await new Promise<void>((resolve) => { proxy?.close(() => resolve()); proxy?.closeAllConnections(); });
  await rm(directory, { recursive: true, force: true });
});

async function connect(context: BrowserContext) {
  await context.addInitScript((port) => {
    const NativeWebSocket = window.WebSocket;
    window.WebSocket = class extends NativeWebSocket {
      constructor(url: string | URL, protocols?: string | string[]) {
        const target = new URL(url);
        if (target.port === '1234') target.port = port;
        super(target, protocols);
      }
    };
  }, new URL(runtime.server.webSocketURL).port);
}

async function login(page: Page, subject: string) {
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).last().click();
  await page.getByRole('button', { name: subject, exact: true }).click();
  await expect(page.getByRole('button', { name: 'Đăng xuất', exact: true })).toBeVisible();
}

async function create(page: Page, title: string) {
  await page.goto(origin);
  await login(page, 'Alice');
  await page.getByRole('textbox', { name: 'Tên tài liệu mới' }).fill(title);
  await page.getByRole('button', { name: 'Tạo tài liệu', exact: true }).click();
  await expect(page.locator('.tiptap-editor')).toBeVisible();
  return page.url();
}

async function mutate(page: Page, method: string, body: unknown) {
  return page.evaluate(async ({ method, body }) => (await fetch('/api/access', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).status, { method, body });
}

test('owner invites an editor, reduces active access to viewer and revokes the open connection', async ({ page, context, browser }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await connect(context);
  const url = await create(page, 'Shared authenticated document');
  const docName = new URL(url).searchParams.get('doc')!;
  await page.locator('.tiptap-editor').fill('Owner content');
  await expect(page.locator('.sync-badge')).toContainText('Đã đồng bộ');
  await page.getByRole('button', { name: 'Quản lý quyền tài liệu' }).click();
  await page.getByRole('textbox', { name: 'Email được cấp quyền' }).fill('bob@example.test');
  await page.getByRole('button', { name: 'Mời', exact: true }).click();
  await expect(page.getByText('bob@example.test · editor')).toBeVisible();
  expect(await page.locator('.access-popover').evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  const peerContext = await browser.newContext();
  try {
    await connect(peerContext);
    const peer = await peerContext.newPage();
    await peer.goto(url);
    await login(peer, 'Bob');
    await expect(peer.locator('.tiptap-editor')).toContainText('Owner content');
    await expect(peer.getByRole('button', { name: 'Quản lý quyền tài liệu' })).toHaveCount(0);
    await peer.locator('.tiptap-editor').fill('Editor content');
    await expect(page.locator('.tiptap-editor')).toContainText('Editor content');
    await peer.getByRole('button', { name: 'Lịch sử phiên bản', exact: true }).click();
    await expect(peer.getByRole('button', { name: 'Đặt tên và ghim' })).toHaveCount(0);
    const target = { docName, issuer: provider.issuer, subject: 'bob' };
    expect(await mutate(page, 'PATCH', { ...target, role: 'viewer' })).toBe(200);
    await expect(peer.getByRole('heading', { name: 'Quyền truy cập đã thay đổi hoặc phiên đã hết hạn' })).toBeVisible();
    await peer.reload();
    await peer.getByRole('button', { name: 'Mở bản trên máy chủ', exact: true }).click();
    await expect(peer.locator('.tiptap-editor')).toHaveAttribute('contenteditable', 'false');
    await expect(peer.getByRole('button', { name: 'In đậm', exact: true })).toHaveCount(0);
    expect(await mutate(page, 'DELETE', target)).toBe(200);
    await expect(peer.getByRole('heading', { name: 'Quyền truy cập đã thay đổi hoặc phiên đã hết hạn' })).toBeVisible();
    await peer.reload();
    await expect(peer.getByRole('heading', { name: 'Bạn chưa có quyền truy cập tài liệu' })).toBeVisible();
  } finally { await peerContext.close(); }
});

test('logout preserves offline edits privately and account switching cannot reveal another identity draft', async ({ page, context }) => {
  await connect(context);
  const url = await create(page, 'Private draft isolation');
  const docName = new URL(url).searchParams.get('doc')!;
  await page.locator('.tiptap-editor').fill('Shared state');
  await expect(page.locator('.sync-badge')).toContainText('Đã đồng bộ');
  expect(await mutate(page, 'POST', { docName, email: 'bob@example.test', role: 'editor' })).toBe(200);
  await page.getByRole('button', { name: 'Tạm ngắt đồng bộ', exact: true }).click();
  await page.locator('.tiptap-editor').fill('Alice private offline text');
  await expect(page.locator('.local-save-status')).toHaveText('Đã lưu trên thiết bị');
  await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
  await expect(page.locator('.tiptap-editor')).toHaveCount(0);
  await login(page, 'Bob');
  await expect(page.locator('.tiptap-editor')).toContainText('Shared state');
  await expect(page.locator('.tiptap-editor')).not.toContainText('Alice private');
  await expect(page.getByRole('button', { name: /Tải bản sao lưu/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
  await login(page, 'Alice');
  await expect(page.getByRole('heading', { name: 'Bản nháp cần được giữ riêng' })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Tải bản sao lưu 1', exact: true }).click();
  const backup = await download;
  expect(backup.suggestedFilename()).toBe('crdt-editor-draft-backup.json');
  const Y = await import('yjs');
  const recovered = new Y.Doc();
  Y.applyUpdate(recovered, Buffer.from(JSON.parse(await readFile((await backup.path())!, 'utf8')).update, 'base64'));
  expect(recovered.getXmlFragment('default').toString()).toContain('Alice private offline text');
  recovered.destroy();
});

test('logout and account switching hide private content in another open tab', async ({ page, context }) => {
  await connect(context);
  const url = await create(page, 'Cross-tab account isolation');
  await page.locator('.tiptap-editor').fill('Alice private content');
  await expect(page.locator('.sync-badge')).toContainText('Đã đồng bộ');
  const peer = await context.newPage();
  await peer.goto(url);
  await expect(peer.locator('.tiptap-editor')).toContainText('Alice private content');
  await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
  await expect(peer.locator('.tiptap-editor')).toHaveCount(0);
  await expect(peer.getByRole('button', { name: /Tải bản sao lưu/ })).toHaveCount(0);
  await login(page, 'Bob');
  await expect(peer.getByRole('heading', { name: 'Bạn chưa có quyền truy cập tài liệu' })).toBeVisible();
  await expect(peer.getByRole('button', { name: /Tải bản sao lưu/ })).toHaveCount(0);
});

test('revoked offline edits remain private after reconnect and fresh access uses the server copy', async ({ page, context, browser }) => {
  await connect(context);
  const url = await create(page, 'Revoked offline draft');
  const docName = new URL(url).searchParams.get('doc')!;
  await page.locator('.tiptap-editor').fill('Accepted content');
  await expect(page.locator('.sync-badge')).toContainText('Đã đồng bộ');
  expect(await mutate(page, 'POST', { docName, email: 'bob@example.test', role: 'editor' })).toBe(200);
  const peerContext = await browser.newContext();
  try {
    await connect(peerContext);
    const peer = await peerContext.newPage();
    await peer.goto(url);
    await login(peer, 'Bob');
    await expect(peer.locator('.tiptap-editor')).toContainText('Accepted content');
    await peer.getByRole('button', { name: 'Tạm ngắt đồng bộ', exact: true }).click();
    await peer.locator('.tiptap-editor').fill('Unaccepted private changes');
    const target = { docName, issuer: provider.issuer, subject: 'bob' };
    expect(await mutate(page, 'DELETE', target)).toBe(200);
    await peer.getByRole('button', { name: 'Tiếp tục đồng bộ', exact: true }).click();
    await expect(peer.getByRole('heading', { name: 'Quyền truy cập đã thay đổi hoặc phiên đã hết hạn' })).toBeVisible();
    await expect(page.locator('.tiptap-editor')).toContainText('Accepted content');
    await expect(page.locator('.tiptap-editor')).not.toContainText('Unaccepted');
    expect(await mutate(page, 'POST', { ...target, role: 'editor' })).toBe(200);
    await peer.getByRole('button', { name: 'Mở bản trên máy chủ', exact: true }).click();
    await expect(peer.locator('.tiptap-editor')).toContainText('Accepted content');
    await expect(peer.locator('.tiptap-editor')).not.toContainText('Unaccepted');
    await expect(peer.getByRole('button', { name: 'Tải bản sao lưu 1', exact: true })).toBeVisible();
  } finally { await peerContext.close(); }
});
