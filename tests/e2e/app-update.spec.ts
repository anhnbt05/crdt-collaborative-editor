import { test, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import { mkdtemp, readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const clientDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '../../client');
let builds: string[];
let activeBuild: string;
let origin: string;
let server: Server;

test.beforeAll(async () => {
  test.setTimeout(180000);
  const output = await mkdtemp(join(tmpdir(), 'crdt-pwa-builds-'));
  builds = ['build-A', 'build-B', 'missing-metadata'].map((name) => join(output, name));
  for (const [index, build] of builds.entries()) {
    if (index === 2) {
      execFileSync(process.execPath, ['--input-type=module', '-e',
        'import {build} from "vite"; await build({define:{__APP_RELEASE__:JSON.stringify({development:false})},build:{outDir:process.env.PWA_FIXTURE_DIR},logLevel:"error"})',
      ], { cwd: clientDirectory, env: { ...process.env, PWA_FIXTURE_DIR: build }, stdio: 'pipe' });
      continue;
    }
    execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', build, '--logLevel', 'error'], {
      cwd: clientDirectory,
      env: { ...process.env, APP_BUILD_ID: index === 0 ? 'build-A' : 'build-B' },
      stdio: 'pipe',
    });
  }
  activeBuild = builds[0];
  server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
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
  await new Promise<void>((resolve, reject) => {
    if (!server) { resolve(); return; }
    server.close((error) => error ? reject(error) : resolve());
    server.closeAllConnections();
  });
});

test.beforeEach(() => { activeBuild = builds[0]; });

async function openDocument(page: Page, name: string) {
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

test('missing release metadata stays readable and can be copied at 320px', async ({ page }) => {
  activeBuild = builds[2];
  await page.setViewportSize({ width: 320, height: 640 });
  await openDocument(page, `missing-metadata-${Date.now()}`);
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
  expect(await page.locator('.release-popover').evaluate((element) => element.getBoundingClientRect().right)).toBeLessThanOrEqual(320);
});

test('old and new builds keep their identity; offline update preserves the draft on mobile', async ({ browser }) => {
  const oldContext = await browser.newContext({ viewport: { width: 320, height: 740 } });
  const newContext = await browser.newContext();
  try {
    const page = await oldContext.newPage();
    await openDocument(page, `release-mobile-${Date.now()}`);
    await expectBuild(page, 'build-A');
    await page.locator('.status-btn.disconnect').click();
    await page.locator('.tiptap-editor').fill('Bản nháp offline cần được giữ nguyên');
    await deployNextBuild(page);
    const freshPage = await newContext.newPage();
    await openDocument(freshPage, `new-release-${Date.now()}`);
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
  } finally {
    await oldContext.close();
    await newContext.close();
  }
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
