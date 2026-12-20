import { useCollaborationServer } from './helpers/collaboration';
import { test, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createCollaborationServer, type ServerRuntime } from '../../server/src/bootstrap/createServer';
import { CURRENT_CONTRACT } from '../../shared/compatibility';

const clientDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '../../client');
const publicSite = 'https://syncwrite.example';
let builds: string[];
let activeBuild: string;
let origin: string;
let server: Server;
let collaboration: ServerRuntime;
let Y: typeof import('yjs');
let documentDirectory: string;
let buildDirectory: string;

test.beforeAll(async () => {
  test.setTimeout(180000);
  Y = await import('yjs');
  documentDirectory = await mkdtemp(join(tmpdir(), 'crdt-pwa-documents-'));
  collaboration = createCollaborationServer({ authentication: false, port: 0, quiet: true, stopOnSignals: false,
    dataDirectory: documentDirectory });
  collaboration.server.configure({ unloadImmediately: false });
  await collaboration.server.listen();
  buildDirectory = await mkdtemp(join(tmpdir(), 'crdt-pwa-builds-'));
  builds = ['build-A', 'build-B', 'missing-metadata'].map((name) => join(buildDirectory, name));
  for (const [index, build] of builds.entries()) {
    if (index === 2) {
      execFileSync(process.execPath, ['--input-type=module', '-e',
        'import {build} from "vite"; await build({define:{__APP_RELEASE__:JSON.stringify({development:false})},build:{outDir:process.env.PWA_FIXTURE_DIR},logLevel:"error"})',
      ], { cwd: clientDirectory, env: { ...process.env, SITE_URL: publicSite, PWA_FIXTURE_DIR: build }, stdio: 'pipe' });
      continue;
    }
    execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', build, '--logLevel', 'error'], {
      cwd: clientDirectory,
      env: { ...process.env, SITE_URL: publicSite, APP_BUILD_ID: index === 0 ? 'build-A' : 'build-B' },
      stdio: 'pipe',
    });
  }
  activeBuild = builds[0];
  server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
      if (pathname === '/api/auth/session') { response.writeHead(200, { 'Content-Type': 'application/json' }); response.end(JSON.stringify({ enabled: false, account: null })); return; }
      const relative = pathname === '/' ? '/index.html' : pathname;
      let file: string | undefined;
      for (const directory of [activeBuild, ...builds]) {
        const candidate = resolve(directory, `.${relative}`);
        if (!candidate.startsWith(`${directory}${sep}`)) continue;
        if (await stat(candidate).then((entry) => entry.isFile()).catch(() => false)) { file = candidate; break; }
      }
      if (!file) { response.writeHead(404); response.end(); return; }
      const contentTypes: Record<string, string> = {
        '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css',
        '.json': 'application/json', '.webmanifest': 'application/manifest+json',
        '.woff': 'font/woff', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml',
      };
      response.writeHead(200, { 'Content-Type': contentTypes[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
      response.end(await readFile(file));
    } catch {
      response.writeHead(500);
      response.end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('PWA test server did not bind');
  origin = `http://127.0.0.1:${address.port}`;
});

test.afterAll(async () => {
  await collaboration?.server.destroy();
  await new Promise<void>((resolve, reject) => {
    if (!server) { resolve(); return; }
    server.close((error) => error ? reject(error) : resolve());
    server.closeAllConnections();
  });
  if (documentDirectory) await rm(documentDirectory, { recursive: true, force: true });
  if (buildDirectory) await rm(buildDirectory, { recursive: true, force: true });
});

test.beforeEach(() => { activeBuild = builds[0]; });

async function openDocument(page: Page, name: string) {
  await useCollaborationServer(page, collaboration.server.webSocketURL);
  await page.goto(`${origin}/?user=Alice&doc=${name}`);
  await expect(page.locator('.tiptap-editor')).toBeVisible();
  await page.waitForFunction(async () => {
    await navigator.serviceWorker.ready;
    return navigator.serviceWorker.controller !== null;
  });
}

async function expectBuild(page: Page, build: string) {
  await page.getByRole('button', { name: 'Phiên bản ứng dụng', exact: true }).click();
  await expect(page.getByTestId('app-release-build')).toHaveText(build);
  await expect(page.locator('.release-environment')).toHaveText('Production');
  await page.keyboard.press('Escape');
}

async function deployNextBuild(page: Page) {
  activeBuild = builds[1];
  await page.evaluate(async () => { await (await navigator.serviceWorker.ready).update(); });
  await expect(page.getByRole('region', { name: 'Cập nhật ứng dụng' })).toBeVisible({ timeout: 20000 });
}

test('production homepage defers editor scripts and keeps document titles out of public metadata', async ({ page }) => {
  await useCollaborationServer(page, collaboration.server.webSocketURL);
  const response = await page.goto(origin);
  const html = await response!.text();
  expect(html).toContain(`rel="canonical" href="${publicSite}/"`);
  expect(html).toContain('name="robots" content="index, follow"');
  await expect(page.locator('.welcome')).toBeVisible();
  const resources = await page.evaluate(() => performance.getEntriesByType('resource').map((resource) => resource.name));
  expect(resources.some((url) => /\/(Editor-|tiptap-vendor-|collaboration-vendor-)/.test(new URL(url).pathname))).toBe(false);
  await page.getByRole('textbox', { name: 'Tên tài liệu mới' }).fill('Tài liệu thử SEO');
  await page.getByRole('button', { name: 'Tạo tài liệu', exact: true }).click();
  await expect(page.locator('.tiptap-editor')).toBeVisible();
  await expect(page).toHaveTitle('Tài liệu thử SEO - SyncWrite');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow');
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', 'SyncWrite - Cùng viết, cùng hoàn thành');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${publicSite}/`);
  await page.getByRole('button', { name: 'Trang bắt đầu SyncWrite', exact: true }).click();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'index, follow');
  await expect(page).toHaveTitle('SyncWrite - Cùng viết, cùng hoàn thành');
});

test('missing release metadata stays readable and can be copied at 320px', async ({ page }) => {
  activeBuild = builds[2];
  await page.setViewportSize({ width: 320, height: 640 });
  await openDocument(page, `missing-metadata-${Date.now()}`);
  await expect(page).toHaveTitle(/ - SyncWrite$/);
  const manifestUrl = await page.locator('link[rel="manifest"]').getAttribute('href');
  const manifest = await (await page.request.get(new URL(manifestUrl!, page.url()).href)).json();
  expect(manifest.name).toBe('SyncWrite');
  expect(manifest.short_name).toBe('SyncWrite');
  expect(manifest.icons).toContainEqual({ src: 'pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' });
  await page.context().setOffline(true);
  const cachedIcons = await page.evaluate(async (icons: Array<{ src: string }>) => {
    return await Promise.all(['/favicon.png', '/logo.png', ...icons.map((icon) => icon.src)].map(async (url) => {
      const response = await fetch(url);
      return response.ok && response.headers.get('content-type') === 'image/png';
    }));
  }, manifest.icons);
  expect(cachedIcons.every(Boolean)).toBe(true);
  await page.context().setOffline(false);
  await page.getByRole('button', { name: 'Phiên bản ứng dụng', exact: true }).click();
  await expect(page.getByTestId('app-release-version')).toHaveText('Không xác định');
  await expect(page.getByTestId('app-release-build')).toHaveText('Không xác định');
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (text: string) => { document.documentElement.dataset.copiedVersion = text; } },
    });
  });
  await page.getByRole('button', { name: 'Sao chép phiên bản', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Đã sao chép', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.dataset.copiedVersion)).toContain('Build: Không xác định');
  expect(await page.evaluate(() => document.documentElement.dataset.copiedVersion)).toMatch(/^SyncWrite /);
  expect(await page.locator('.release-popover').evaluate((element) => element.getBoundingClientRect().right)).toBeLessThanOrEqual(320);
});

test('old and new builds keep their identity; offline update preserves the draft on mobile', async ({ browser }) => {
  const oldContext = await browser.newContext({ viewport: { width: 320, height: 740 } });
  const newContext = await browser.newContext();
  try {
    const page = await oldContext.newPage();
    const name = `release-mobile-${Date.now()}`;
    await openDocument(page, name);
    await expectBuild(page, 'build-A');
    await page.locator('.status-btn.disconnect').click();
    await page.locator('.tiptap-editor').fill('Bản nháp offline cần được giữ nguyên');
    await deployNextBuild(page);
    const freshPage = await newContext.newPage();
    await openDocument(freshPage, name);
    await expectBuild(freshPage, 'build-B');

    await oldContext.setOffline(true);
    await page.reload();
    await expect(page.locator('.tiptap-editor')).toContainText('Bản nháp offline cần được giữ nguyên');
    await expectBuild(page, 'build-A');
    const banner = page.getByRole('region', { name: 'Cập nhật ứng dụng' });
    await expect(banner).toBeVisible();
    expect(await banner.evaluate((element) => element.getBoundingClientRect().right)).toBeLessThanOrEqual(320);
    await banner.getByRole('button', { name: 'Để sau', exact: true }).last().click();
    await expect(banner).toBeHidden();
    await page.getByRole('button', { name: 'Phiên bản ứng dụng', exact: true }).click();
    await Promise.all([
      page.waitForEvent('load'),
      page.getByRole('button', { name: 'Cập nhật', exact: true }).click(),
    ]);
    await expect(page.locator('.tiptap-editor')).toContainText('Bản nháp offline cần được giữ nguyên');
    await expectBuild(page, 'build-B');
    await oldContext.setOffline(false);
    await expect(page.locator('.sync-badge')).toContainText('Đã đồng bộ', { timeout: 20000 });
    await expect(freshPage.locator('.tiptap-editor')).toContainText('Bản nháp offline cần được giữ nguyên');
  } finally {
    await oldContext.close();
    await newContext.close();
  }
});

test('an incompatible offline draft stays quarantined across a real service-worker update', async ({ page }) => {
  const name = `pwa-incompatible-${Date.now()}`;
  await openDocument(page, name);
  await page.locator('.status-btn.disconnect').click();
  await page.locator('.tiptap-editor').fill('Offline draft before schema upgrade');
  await deployNextBuild(page);
  collaboration.contracts.set(name, { protocolVersion: 1, schemaVersion: 2 });
  const current = collaboration.server.documents.get(name)!;
  const future = new Y.Doc();
  const unknown = new Y.XmlElement('future-widget');
  unknown.setAttribute('future-value', 'preserved on server');
  future.getXmlFragment('default').insert(0, [unknown]);
  Y.applyUpdate(current, Y.encodeStateAsUpdate(future));
  future.destroy();
  const serverState = current.getXmlFragment('default').toString();
  await page.locator('.status-btn.reconnect').click();
  await expect(page.getByRole('heading', { name: 'Cần cập nhật để tiếp tục' })).toBeVisible();
  await Promise.all([
    page.waitForEvent('load'),
    page.getByRole('button', { name: 'Cập nhật ứng dụng', exact: true }).click(),
  ]);
  await expectBuild(page, 'build-B');
  await expect(page.locator('.tiptap-editor')).toHaveCount(0);
  await expect(page.getByText('Đã đồng bộ', { exact: true })).toHaveCount(0);
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Tải bản sao lưu 1 (.md)', exact: true }).click();
  const file = await downloaded;
  expect(file.suggestedFilename()).toMatch(/\.md$/);
  const backup = await readFile(await file.path(), 'utf8');
  expect(backup).toContain('Offline draft before schema upgrade');
  expect(current.getXmlFragment('default').toString()).toBe(serverState);
});

test('a pre-restore offline draft stays separate across a real service-worker update', async ({ page }) => {
  const name = `pwa-restore-${Date.now()}`;
  await openDocument(page, name);
  await page.locator('.tiptap-editor').fill('Server original');
  const historyUrl = `${collaboration.server.httpURL}/api/history?doc=${name}`;
  await expect.poll(async () => (await (await fetch(historyUrl)).json() as unknown[]).length, { timeout: 15000 }).toBe(1);
  await expect(page.locator('.sync-badge')).toContainText('Đã đồng bộ');
  await page.locator('.status-btn.disconnect').click();
  await page.locator('.tiptap-editor').press('End');
  await page.keyboard.insertText(' draft before restore');
  await deployNextBuild(page);
  const [entry] = await (await fetch(historyUrl)).json() as Array<{ id: string }>;
  const selected = await (await fetch(`${collaboration.server.httpURL}/api/history/preview?doc=${name}&id=${entry.id}`)).json() as { precondition: string };
  const result = await fetch(`${collaboration.server.httpURL}/api/history/restore`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ docName: name, id: entry.id, contract: CURRENT_CONTRACT, precondition: selected.precondition }),
  });
  expect(result.ok).toBe(true);
  await page.locator('.status-btn.reconnect').click();
  await expect(page.getByRole('heading', { name: 'Tài liệu đã được khôi phục' })).toBeVisible();
  await Promise.all([
    page.waitForEvent('load'),
    page.getByRole('button', { name: 'Cập nhật ứng dụng', exact: true }).click(),
  ]);
  await expectBuild(page, 'build-B');
  await expect(page.locator('.tiptap-editor')).toHaveCount(0);
  await expect(page.getByText('Đã đồng bộ', { exact: true })).toHaveCount(0);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Tải bản sao lưu 1 (.md)', exact: true }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.md$/);
  const backup = await readFile(await file.path(), 'utf8');
  expect(backup).toContain('draft before restore');
  await page.getByRole('button', { name: 'Mở bản trên máy chủ', exact: true }).click();
  await expect(page.locator('.tiptap-editor')).toHaveText('Server original');
  await page.getByRole('button', { name: /^Bản sao lưu/ }).click();
  await expect(page.getByRole('button', { name: 'Tải bản sao lưu 1 (.md)', exact: true })).toBeVisible();
});

test('failed local save prevents reload; updating one tab leaves the other tab editing its old build', async ({ browser }) => {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const other = await context.newPage();
    await openDocument(page, `release-error-${Date.now()}`);
    await openDocument(other, `release-other-${Date.now()}`);
    await other.locator('.status-btn.disconnect').click();
    await other.locator('.tiptap-editor').fill('Tab còn lại đang viết');
    await deployNextBuild(page);
    await page.evaluate(() => {
      const original = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function (...args) {
        if (args[0] === 'updates' && args[1] === 'readwrite') throw new Error('Test: local storage unavailable');
        return original.apply(this, args);
      };
      window.addEventListener('restore-test-storage', () => { IDBDatabase.prototype.transaction = original; }, { once: true });
    });
    const banner = page.getByRole('region', { name: 'Cập nhật ứng dụng' });
    await banner.getByRole('button', { name: 'Cập nhật', exact: true }).click();
    await expect(banner.getByRole('alert')).toContainText('Test: local storage unavailable');
    await expectBuild(page, 'build-A');
    await page.evaluate(() => window.dispatchEvent(new Event('restore-test-storage')));
    await Promise.all([
      page.waitForEvent('load'),
      banner.getByRole('button', { name: 'Cập nhật', exact: true }).click(),
    ]);
    await expect(page.locator('.tiptap-editor')).toBeVisible();
    await expectBuild(page, 'build-B');

    await expectBuild(other, 'build-A');
    await expect(other.locator('.tiptap-editor')).toContainText('Tab còn lại đang viết');
    await other.locator('.tiptap-editor').press('End');
    await other.keyboard.insertText(' và tiếp tục viết');
    await context.setOffline(true);
    await Promise.all([
      other.waitForEvent('load'),
      other.getByRole('region', { name: 'Cập nhật ứng dụng' }).getByRole('button', { name: 'Cập nhật', exact: true }).click(),
    ]);
    await expect(other.locator('.tiptap-editor')).toContainText('Tab còn lại đang viết và tiếp tục viết');
    await expectBuild(other, 'build-B');
  } finally {
    await context.close();
  }
});
