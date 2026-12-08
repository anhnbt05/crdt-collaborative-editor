import { test, expect } from '@playwright/test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type ServerRuntime } from '../../server/src/createServer';

let runtime: ServerRuntime;
let directory: string;
let Y: typeof import('yjs');
test.beforeAll(async () => {
  Y = await import('yjs');
  directory = await mkdtemp(join(tmpdir(), 'crdt-browser-compatibility-'));
  runtime = createServer({ auth: { required: false }, port: 0, dataDirectory: directory, quiet: true, stopOnSignals: false });
  runtime.server.configure({ unloadImmediately: false });
  await runtime.server.listen();
});
test.afterAll(async () => {
  await runtime?.server.destroy();
  if (directory) await rm(directory, { recursive: true, force: true });
});
test.beforeEach(async ({ context }) => {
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
});

test('offline edits are quarantined after the server schema changes and survive reload', async ({ page }) => {
  const name = `offline-contract-${Date.now()}`;
  await page.goto(`/?user=Alice&doc=${name}`);
  await expect(page.locator('.tiptap-editor')).toBeVisible();
  await page.locator('.status-btn.disconnect').click();
  await page.locator('.tiptap-editor').fill('Bản nháp chỉ có trên máy Alice');
  runtime.contracts.set(name, { protocolVersion: 1, schemaVersion: 2 });
  const serverDocument = runtime.server.documents.get(name)!;
  const future = new Y.Doc();
  const unknown = new Y.XmlElement('future-widget');
  unknown.setAttribute('future-value', 'server keeps this');
  future.getXmlFragment('default').insert(0, [unknown]);
  Y.applyUpdate(serverDocument, Y.encodeStateAsUpdate(future));
  future.destroy();
  const serverContent = serverDocument.getXmlFragment('default').toString();
  await page.locator('.status-btn.reconnect').click();
  await expect(page.getByRole('heading', { name: 'Cần cập nhật để tiếp tục' })).toBeVisible();
  await expect(page.locator('.tiptap-editor')).toHaveCount(0);
  await expect(page.getByText('Đã đồng bộ', { exact: true })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Bản nháp cần được giữ riêng' })).toBeVisible();
  await expect(page.locator('.tiptap-editor')).toHaveCount(0);
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Tải bản sao lưu 1', exact: true }).click();
  const backup = JSON.parse(await readFile((await (await downloaded).path())!, 'utf8'));
  const recovered = new Y.Doc();
  Y.applyUpdate(recovered, Buffer.from(backup.update, 'base64'));
  expect(recovered.getXmlFragment('default').toString()).toContain('Bản nháp chỉ có trên máy Alice');
  recovered.destroy();
  expect(serverDocument.getXmlFragment('default').toString()).toBe(serverContent);
});

test('an open editor stops before receiving content from a newly unsupported schema', async ({ page }) => {
  const name = `active-contract-${Date.now()}`;
  await page.goto(`/?user=Alice&doc=${name}`);
  await expect(page.locator('.tiptap-editor')).toBeVisible();
  runtime.contracts.set(name, { protocolVersion: 1, schemaVersion: 2 });
  const future = new Y.Doc();
  const unknown = new Y.XmlElement('future-widget');
  unknown.setAttribute('future-value', 'never normalize');
  future.getXmlFragment('default').insert(0, [unknown]);
  Y.applyUpdate(runtime.server.documents.get(name)!, Y.encodeStateAsUpdate(future));
  future.destroy();
  await expect(page.getByRole('heading', { name: 'Cần cập nhật để tiếp tục' })).toBeVisible();
  await expect(page.locator('.tiptap-editor')).toHaveCount(0);
  expect(runtime.server.documents.get(name)!.getXmlFragment('default').toString()).toContain('future-value="never normalize"');
});

test('unversioned local content stays outside the editor and can be backed up on mobile', async ({ page }) => {
  const name = `legacy-browser-${Date.now()}`;
  const document = new Y.Doc();
  const widget = new Y.XmlElement('future-widget');
  widget.setAttribute('future-value', 'keep this');
  document.getXmlFragment('default').insert(0, [widget]);
  const update = [...Y.encodeStateAsUpdate(document)];
  document.destroy();
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto('/');
  await page.evaluate(async ({ name, update }) => {
    await new Promise<void>((resolve, reject) => {
      const opening = indexedDB.open(name, 1);
      opening.onupgradeneeded = () => {
        opening.result.createObjectStore('updates', { autoIncrement: true });
        opening.result.createObjectStore('custom');
      };
      opening.onerror = () => reject(opening.error);
      opening.onsuccess = () => {
        const db = opening.result;
        const transaction = db.transaction('updates', 'readwrite');
        transaction.objectStore('updates').add(new Uint8Array(update));
        transaction.oncomplete = () => { db.close(); resolve(); };
        transaction.onerror = () => reject(transaction.error);
      };
    });
  }, { name, update });
  await page.goto(`/?user=Alice&doc=${name}`);
  await expect(page.getByRole('heading', { name: 'Bản nháp cần được giữ riêng' })).toBeVisible();
  await expect(page.locator('.tiptap-editor')).toHaveCount(0);
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Tải bản sao lưu 1', exact: true }).click();
  const file = await downloaded;
  const backup = JSON.parse(await readFile((await file.path())!, 'utf8'));
  const recovered = new Y.Doc();
  Y.applyUpdate(recovered, Buffer.from(backup.update, 'base64'));
  expect(recovered.getXmlFragment('default').toString()).toContain('future-value="keep this"');
  recovered.destroy();
  await page.getByRole('button', { name: 'Mở bản trên máy chủ', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.tiptap-editor')).toBeVisible();
  await expect(page.locator('.tiptap-editor')).not.toContainText('future-widget');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.reload();
  await expect(page.locator('.tiptap-editor')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tải bản sao lưu 1', exact: true })).toBeVisible();
});
