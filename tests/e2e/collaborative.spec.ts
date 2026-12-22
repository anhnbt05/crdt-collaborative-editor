/**
 * Playwright E2E Tests — Collaborative Rich-Text Editor
 */
import { test, expect, Page } from '@playwright/test';
import { selectHistoryVersion } from './helpers/history';
import { baseURL as BASE_URL } from './helpers/ports';
import { readFile } from 'node:fs/promises';

const DOC_NAME = 'e2e-demo-doc';

async function openEditor(page: Page, user: string) {
  await page.goto(`${BASE_URL}?user=${user}&doc=${DOC_NAME}`);
  await page.waitForSelector('.tiptap-editor', { timeout: 15000 });
}

async function getEditorContent(page: Page): Promise<string> {
  return page.evaluate(() => {
    const editor = document.querySelector('.tiptap-editor');
    if (!editor) return '';
    const content = editor.cloneNode(true) as HTMLElement;
    content.querySelectorAll('.collaboration-cursor__caret').forEach((cursor) => cursor.remove());
    return content.textContent || '';
  });
}

test.describe('Collaborative Editing E2E', () => {
  test('hai browser tabs thấy cùng nội dung sau khi gõ (real-time sync)', async ({ browser }) => {
    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    const page1 = await ctx1.newPage();
    const page2 = await ctx2.newPage();

    await openEditor(page1, 'Alice');
    await openEditor(page2, 'Bob');

    // Đợi kết nối và awareness
    await page1.waitForTimeout(1000);
    await page2.waitForTimeout(1000);

    // Alice types text
    await page1.locator('.tiptap-editor').click();
    await page1.keyboard.type('Hello from Alice via CRDT!');

    // Wait for WebSocket sync
    await expect
      .poll(
        async () => {
          return getEditorContent(page2);
        },
        { timeout: 10000, intervals: [500] },
      )
      .toContain('Hello from Alice via CRDT!');

    const content2 = await getEditorContent(page2);
    expect(content2).toContain('Hello from Alice via CRDT!');

    // Bob types concurrent text
    await page2.locator('.tiptap-editor').click();
    await page2.keyboard.type(' And Bob replies!');

    await expect
      .poll(
        async () => {
          return getEditorContent(page1);
        },
        { timeout: 10000, intervals: [500] },
      )
      .toContain('And Bob replies!');

    await ctx1.close();
    await ctx2.close();
  });

  test('trạng thái kết nối hiển thị đúng', async ({ page }) => {
    await openEditor(page, 'UserStatusCheck');

    const statusBar = page.locator('.status-bar');
    await expect(statusBar).toBeVisible();

    const statusIndicator = page.locator('.status-indicator');
    await expect(statusIndicator).toBeVisible();
    await expect(statusIndicator).toContainText(/Đã kết nối|Đang kết nối/);
  });

  test('toolbar bold và italic hoạt động', async ({ page }) => {
    const formatDoc = `format-test-${Date.now()}`;
    await page.goto(`${BASE_URL}?user=FormatUser&doc=${formatDoc}`);
    await page.waitForSelector('.tiptap-editor', { timeout: 15000 });

    await page.locator('.tiptap-editor').click();
    await page.keyboard.type('Kiem tra in dam');

    // Select text using keyboard
    const selectKey = process.platform === 'darwin' ? 'Meta+a' : 'Control+a';
    await page.keyboard.press(selectKey);

    // Click bold button
    const boldBtn = page.locator('.toolbar-btn[title*="In đậm"]');
    await boldBtn.click();

    await expect(boldBtn).toHaveClass(/is-active/);

    // Verify strong tag in DOM
    const hasBold = await page.evaluate(() => {
      return !!document.querySelector('.tiptap-editor strong');
    });
    expect(hasBold).toBe(true);
  });

  test('undo/redo qua toolbar và phím tắt', async ({ page }) => {
    // Unique doc name: the server persists documents across test runs.
    const undoDoc = `undo-test-${Date.now()}`;
    await page.goto(`${BASE_URL}?user=UndoUser&doc=${undoDoc}`);
    await page.waitForSelector('.tiptap-editor', { timeout: 15000 });

    const undoBtn = page.locator('.toolbar-btn[title*="Hoàn tác"]');
    const redoBtn = page.locator('.toolbar-btn[title*="Làm lại"]');
    await expect(undoBtn).toBeDisabled();
    await expect(redoBtn).toBeDisabled();

    await page.locator('.tiptap-editor').click();
    await page.keyboard.type('undo me');

    await expect(undoBtn).toBeEnabled();
    await undoBtn.click();
    await expect.poll(() => getEditorContent(page)).toBe('');

    await expect(redoBtn).toBeEnabled();
    await redoBtn.click();
    await expect.poll(() => getEditorContent(page)).toBe('undo me');

    // Keyboard path: Mod-z / Mod-Shift-z (focus editor first)
    const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
    await page.locator('.tiptap-editor').click();
    await page.keyboard.press(`${mod}+z`);
    await expect.poll(() => getEditorContent(page)).toBe('');
    await page.keyboard.press(`${mod}+Shift+z`);
    await expect.poll(() => getEditorContent(page)).toBe('undo me');
  });

  test('disconnect và reconnect hoạt động', async ({ page }) => {
    await openEditor(page, 'OfflineUser');

    await page.waitForTimeout(1000);

    // Click disconnect button
    const disconnectBtn = page.locator('.status-btn.disconnect');
    await expect(disconnectBtn).toBeVisible();
    await disconnectBtn.click();

    // Verify disconnected state
    const reconnectBtn = page.locator('.status-btn.reconnect');
    await expect(reconnectBtn).toBeVisible();

    const statusIndicator = page.locator('.status-indicator');
    await expect(statusIndicator).toContainText('Đã tạm ngắt đồng bộ');

    // Click reconnect
    await reconnectBtn.click();

    // Verify reconnected state
    await expect(disconnectBtn).toBeVisible({ timeout: 5000 });
  });

  test('IndexedDB offline edit survives reload and re-syncs with concurrent tab edits', async ({
    browser,
  }) => {
    const docName = `reload-offline-${Date.now()}`;
    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    const page1 = await ctx1.newPage();
    const page2 = await ctx2.newPage();

    await page1.goto(`${BASE_URL}?user=ReloadAlice&doc=${docName}`);
    await page2.goto(`${BASE_URL}?user=ConcurrentBob&doc=${docName}`);
    await page1.waitForSelector('.tiptap-editor', { timeout: 15000 });
    await page2.waitForSelector('.tiptap-editor', { timeout: 15000 });

    await page1.locator('.status-btn.disconnect').click();
    await expect(page1.locator('.status-btn.reconnect')).toBeVisible();
    await page1.locator('.tiptap-editor').click();
    await page1.keyboard.type(' Alice offline before reload');

    await page2.locator('.tiptap-editor').click();
    await page2.keyboard.type(' Bob edited while Alice was offline');
    await expect
      .poll(() => getEditorContent(page2), { timeout: 10000 })
      .toContain('Bob edited while Alice was offline');
    await expect(page1.locator('.local-save-status')).toHaveText('Đã lưu trên thiết bị');

    await page1.reload();
    await page1.waitForSelector('.tiptap-editor', { timeout: 15000 });
    await expect
      .poll(() => getEditorContent(page1), { timeout: 15000 })
      .toContain('Alice offline before reload');
    await expect
      .poll(() => getEditorContent(page1), { timeout: 15000 })
      .toContain('Bob edited while Alice was offline');
    await expect
      .poll(() => getEditorContent(page2), { timeout: 15000 })
      .toContain('Alice offline before reload');

    await ctx1.close();
    await ctx2.close();
  });

  test('offline status and local Markdown export', async ({ page }) => {
    const docName = `demo-tools-${Date.now()}`;
    await page.goto(`${BASE_URL}?user=Demo&doc=${docName}`);
    await page.waitForSelector('.tiptap-editor', { timeout: 15000 });
    await page.locator('.status-btn.disconnect').click();
    await page.locator('.tiptap-editor').click();
    await page.keyboard.type('Local export while offline');
    await expect(page.getByRole('status')).toContainText('Chờ đồng bộ lên máy chủ');

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Tải Markdown' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe(`${docName}.md`);
    expect(await readFile(await download.path(), 'utf8')).toContain('Local export while offline');

    await page.locator('.status-btn.reconnect').click();
    await expect(page.locator('.sync-badge')).toContainText('Đã đồng bộ', { timeout: 10000 });
  });

  test('Back và Forward chuyển về đúng tài liệu', async ({ page }) => {
    const firstDoc = `navigation-first-${Date.now()}`;
    const secondDoc = `navigation-second-${Date.now()}`;
    await page.goto(`${BASE_URL}?user=Navigator&doc=${firstDoc}`);
    await expect(page.locator('.doc-switcher-trigger')).toHaveText(firstDoc);

    await page.locator('.doc-switcher-trigger').click();
    await page.getByRole('textbox', { name: 'Liên kết hoặc mã tài liệu' }).fill(secondDoc);
    await page.getByRole('textbox', { name: 'Liên kết hoặc mã tài liệu' }).press('Enter');
    await expect(page.locator('.doc-switcher-trigger')).toHaveText(secondDoc);

    await page.goBack();
    await expect(page.locator('.doc-switcher-trigger')).toHaveText(firstDoc);
    await page.goForward();
    await expect(page.locator('.doc-switcher-trigger')).toHaveText(secondDoc);
  });

  test('tạo tài liệu trống riêng và mở lại tài liệu hiện tại bằng tên', async ({ page }) => {
    const original = `document-actions-${Date.now()}`;
    await page.goto(`${BASE_URL}?doc=${original}&user=Navigator`);
    await page.locator('.tiptap-editor').fill('Nội dung tài liệu ban đầu');
    await expect(page.locator('.local-save-status')).toHaveText('Đã lưu trên thiết bị');

    await page.locator('.doc-switcher-trigger').click();
    await expect(
      page.getByText('Dán liên kết cộng tác hoặc nhập mã đầy đủ', { exact: false }),
    ).toBeVisible();
    await page.getByRole('textbox', { name: 'Liên kết hoặc mã tài liệu', exact: true }).fill('   ');
    await expect(page.getByRole('button', { name: 'Mở tài liệu', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: 'Tạo tài liệu mới', exact: true }).click();
    await page
      .getByRole('textbox', { name: 'Tên tài liệu mới', exact: true })
      .fill('Kế hoạch nhóm');
    await page.getByRole('button', { name: 'Tạo tài liệu', exact: true }).click();
    const created = new URL(page.url()).searchParams.get('doc');
    expect(created).toMatch(/^[0-9a-f-]{36}$/);
    await expect(page.locator('.doc-switcher-trigger')).toHaveText('Kế hoạch nhóm');
    await expect(page.locator('.tiptap-editor')).toHaveText('');

    await page.locator('.doc-switcher-trigger').click();
    await page
      .getByRole('textbox', { name: 'Liên kết hoặc mã tài liệu', exact: true })
      .fill(`  ${original}  `);
    await page.getByRole('button', { name: 'Mở tài liệu', exact: true }).click();
    await expect(page.locator('.doc-switcher-trigger')).toHaveText(original);
    await expect(page.locator('.tiptap-editor')).toHaveText('Nội dung tài liệu ban đầu');
  });

  test('sao chép liên kết cộng tác giữ tên tài liệu và bỏ tên người dùng', async ({ page }) => {
    const name = `share-${Date.now()}`;
    await page.goto(`${BASE_URL}?doc=${name}&user=Alice`);
    await page.evaluate(() =>
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (url: string) => {
            sessionStorage.setItem('copied-url', url);
          },
        },
      }),
    );
    await page.getByRole('button', { name: 'Sao chép liên kết cộng tác', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Đã sao chép liên kết', exact: true }),
    ).toBeVisible();
    const copied = new URL((await page.evaluate(() => sessionStorage.getItem('copied-url')))!);
    expect(copied.searchParams.get('doc')).toBe(name);
    expect(copied.searchParams.has('user')).toBe(false);
  });

  test('lưu trên thiết bị độc lập với xác nhận đồng bộ từ máy chủ', async ({ page }) => {
    let holdIncoming = false;
    const incoming: Array<() => void> = [];
    await page.routeWebSocket('**', (socket) => {
      const upstream = socket.connectToServer();
      upstream.onMessage((message) => {
        if (holdIncoming) incoming.push(() => socket.send(message));
        else socket.send(message);
      });
    });
    await page.goto(`${BASE_URL}?doc=save-ack-${Date.now()}&user=Alice`);
    await expect(page.locator('.sync-badge')).toHaveText('Đã đồng bộ');
    holdIncoming = true;
    await page.locator('.tiptap-editor').fill('Chờ xác nhận máy chủ');
    await expect(page.locator('.local-save-status')).toHaveText('Đã lưu trên thiết bị');
    await expect(page.locator('.sync-badge')).toHaveText('Đang đồng bộ lên máy chủ…');
    await expect.poll(() => incoming.length).toBeGreaterThan(0);
    holdIncoming = false;
    incoming.splice(0).forEach((deliver) => deliver());
    await expect(page.locator('.sync-badge')).toHaveText('Đã đồng bộ');
  });

  test('lưu trên thiết bị đợi transaction hoàn tất và phục hồi sau lỗi ghi', async ({ page }) => {
    await page.goto(`${BASE_URL}?doc=local-commit-${Date.now()}&user=Alice`);
    await expect(page.locator('.local-save-status')).toHaveText('Đã lưu trên thiết bị');
    await page.getByRole('button', { name: 'Tạm ngắt đồng bộ', exact: true }).click();
    await page.evaluate(() => {
      const state = { mode: 'hold', completions: [] as Array<() => void> };
      Object.assign(window, { localSaveTest: state });
      const original = IDBDatabase.prototype.transaction;
      const descriptor = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, 'oncomplete')!;
      IDBDatabase.prototype.transaction = function (...args) {
        const transaction = original.apply(this, args);
        Object.defineProperty(transaction, 'oncomplete', {
          set(callback: ((event: Event) => void) | null) {
            descriptor.set!.call(transaction, (event: Event) => {
              const complete = () => callback?.call(transaction, event);
              if (state.mode === 'hold') state.completions.push(complete);
              else complete();
            });
            if (state.mode === 'abort') transaction.abort();
          },
        });
        return transaction;
      };
    });
    await page.locator('.tiptap-editor').fill('Lần ghi đầu');
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (window as unknown as { localSaveTest: { completions: unknown[] } }).localSaveTest
              .completions.length,
        ),
      )
      .toBeGreaterThan(0);
    await expect(page.locator('.local-save-status')).toHaveText('Đang lưu trên thiết bị…');
    await page.locator('.tiptap-editor').fill('Chỉnh sửa tiếp khi đang ghi');
    await page.evaluate(() => {
      const state = (
        window as unknown as { localSaveTest: { mode: string; completions: Array<() => void> } }
      ).localSaveTest;
      state.mode = 'abort';
      state.completions.splice(0).forEach((complete) => complete());
    });
    await expect(page.locator('.local-save-status')).toContainText('Chưa lưu được trên thiết bị');
    await expect(page.locator('.local-save-status')).toHaveAttribute('role', 'alert');
    await page.evaluate(() => {
      (window as unknown as { localSaveTest: { mode: string } }).localSaveTest.mode = 'normal';
    });
    await page.locator('.tiptap-editor').fill('Nội dung sau khi thử lại');
    await expect(page.locator('.local-save-status')).toHaveText('Đã lưu trên thiết bị');
    await expect(page.locator('.sync-badge')).toHaveText('Chờ đồng bộ lên máy chủ');
    await page.reload();
    await expect(page.locator('.tiptap-editor')).toHaveText('Nội dung sau khi thử lại');
  });

  test('phân biệt mất mạng tự kết nối lại và người dùng tạm ngắt', async ({ page, context }) => {
    await page.goto(`${BASE_URL}?doc=connection-intent-${Date.now()}&user=Alice`);
    await expect(page.locator('.sync-badge')).toHaveText('Đã đồng bộ');
    await context.setOffline(true);
    await expect(page.locator('.status-indicator')).toHaveText(
      'Mất mạng. Tự kết nối lại khi có mạng',
    );
    await expect(page.getByText('Đã đồng bộ', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Đang ngoại tuyến', exact: true })).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Đang ngoại tuyến', exact: true }),
    ).toBeDisabled();
    await page.locator('.tiptap-editor').fill('Chỉnh sửa khi mất mạng');
    await expect(page.locator('.local-save-status')).toHaveText('Đã lưu trên thiết bị');
    await context.setOffline(false);
    await expect(page.locator('.status-indicator')).toHaveText('Đã kết nối', { timeout: 15000 });
    await expect(page.locator('.sync-badge')).toHaveText('Đã đồng bộ', { timeout: 15000 });
    await page.getByRole('button', { name: 'Tạm ngắt đồng bộ', exact: true }).click();
    await context.setOffline(true);
    await context.setOffline(false);
    await expect(page.locator('.status-indicator')).toHaveText('Đã tạm ngắt đồng bộ');
    await page.getByRole('button', { name: 'Tiếp tục đồng bộ', exact: true }).click();
    await expect(page.locator('.sync-badge')).toHaveText('Đã đồng bộ');
  });

  test('khôi phục snapshot thay thế nội dung mới hơn trên các client', async ({ browser }) => {
    const docName = `restore-${Date.now()}`;
    const context = await browser.newContext();
    const author = await context.newPage();
    const observer = await context.newPage();
    const url = `${BASE_URL}?doc=${docName}`;
    await author.goto(`${url}&user=Author`);
    await observer.goto(`${url}&user=Observer`);
    await expect(author.locator('.status-btn.disconnect')).toBeVisible();
    await expect(observer.locator('.status-btn.disconnect')).toBeVisible();

    await author.locator('.tiptap-editor').click();
    await author.keyboard.type('Original content');
    await expect.poll(() => getEditorContent(observer)).toBe('Original content');

    const historyUrl = `${BASE_URL}/api/history?doc=${encodeURIComponent(docName)}`;
    await expect
      .poll(
        async () => {
          const response = await author.request.get(historyUrl);
          return ((await response.json()) as unknown[]).length;
        },
        { timeout: 10000 },
      )
      .toBeGreaterThan(0);
    const [original] = (await (await author.request.get(historyUrl)).json()) as Array<{
      id: string;
    }>;

    await author.locator('.tiptap-editor').click();
    await author.keyboard.type(' newer');
    await expect.poll(() => getEditorContent(observer)).toContain('newer');

    await author.getByRole('button', { name: 'Lịch sử phiên bản' }).click();
    await selectHistoryVersion(
      author.getByRole('dialog', { name: 'Lịch sử phiên bản' }),
      original.id,
    );
    await expect(author.frameLocator('.history-preview iframe').locator('body')).toContainText(
      'Original content',
    );
    await author.getByRole('button', { name: 'Khôi phục phiên bản này' }).click();
    await author.getByRole('button', { name: 'Xác nhận khôi phục', exact: true }).click();
    await expect.poll(() => getEditorContent(author)).toBe('Original content');
    await expect.poll(() => getEditorContent(observer)).toBe('Original content');
    await context.close();
  });

  test('chuyển theme Dracula lưu qua reload', async ({ page }) => {
    await openEditor(page, 'ThemeUser');

    await page.getByRole('button', { name: 'Chọn chủ đề giao diện' }).click();
    await page.getByRole('option', { name: /Dracula/i }).click();

    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dracula');
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#21222c');

    await page.reload();
    await page.waitForSelector('.tiptap-editor', { timeout: 15000 });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dracula');
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#21222c');
  });

  test('mục lục tự cập nhật từ H1 và H2', async ({ page }) => {
    const outlineDoc = `outline-test-${Date.now()}`;
    await page.goto(`${BASE_URL}?user=OutlineUser&doc=${outlineDoc}`);
    await page.waitForSelector('.tiptap-editor', { timeout: 15000 });

    await page.getByRole('button', { name: 'Mục lục tài liệu' }).click();
    const outlinePanel = page.locator('.outline-panel');
    await expect(outlinePanel).toBeVisible();

    await page.locator('.tiptap-editor').click();
    await page.locator('.toolbar-btn[title="Tiêu đề 1"]').click();
    await page.keyboard.type('Chương 1');
    await page.keyboard.press('Enter');
    await page.locator('.toolbar-btn[title="Tiêu đề 2"]').click();
    await page.keyboard.type('Phần 1.1');

    await expect(outlinePanel.locator('.outline-item.level-1')).toContainText('Chương 1');
    await expect(outlinePanel.locator('.outline-item.level-2')).toContainText('Phần 1.1');
  });

  test('đổi tên hiển thị đồng bộ presence sang tab khác', async ({ browser }) => {
    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    const page1 = await ctx1.newPage();
    const page2 = await ctx2.newPage();

    await openEditor(page1, 'Alice');
    await openEditor(page2, 'Bob');

    await expect
      .poll(
        async () => {
          return page2.locator('.status-bar .avatar[title="Alice"]').count();
        },
        { timeout: 10000 },
      )
      .toBe(1);

    await page1.locator('.user-pill').click();
    await page1.getByLabel('Tên hiển thị của bạn').fill('Minh');
    await page1.getByRole('button', { name: 'Lưu' }).click();

    await expect(page1.locator('.user-pill')).toContainText('Minh');
    await expect
      .poll(
        async () => {
          return page2.locator('.status-bar .avatar[title="Minh"]').count();
        },
        { timeout: 10000 },
      )
      .toBe(1);

    await ctx1.close();
    await ctx2.close();
  });

  test('phông chữ tài liệu đồng bộ, lưu vào lịch sử và khôi phục được', async ({ browser }) => {
    const docName = `shared-font-${Date.now()}`;
    const firstContext = await browser.newContext();
    const secondContext = await browser.newContext();
    const author = await firstContext.newPage();
    const reader = await secondContext.newPage();
    await author.goto(`${BASE_URL}?user=FontAuthor&doc=${docName}`);
    await reader.goto(`${BASE_URL}?user=FontReader&doc=${docName}`);
    await author.waitForSelector('.tiptap-editor');
    await reader.waitForSelector('.tiptap-editor');
    await author.locator('.tiptap-editor').click();
    await author.keyboard.type('Shared font');

    const history = async () => {
      const response = await author.request.get(
        `${BASE_URL}/api/history?doc=${encodeURIComponent(docName)}`,
      );
      return (await response.json()) as Array<{ id: string }>;
    };
    const historyCount = async () => (await history()).length;
    await expect.poll(historyCount, { timeout: 15000 }).toBe(1);
    const [original] = await history();

    await author.getByRole('button', { name: 'Chọn phông chữ tài liệu' }).click();
    await author.getByRole('option', { name: /Spectral/i }).click();
    await expect(reader.locator('.font-picker-value')).toHaveText('Spectral');
    await expect
      .poll(() =>
        reader
          .locator('.tiptap-editor')
          .evaluate((element) => getComputedStyle(element).fontFamily.toLowerCase()),
      )
      .toContain('spectral');
    await expect.poll(historyCount, { timeout: 15000 }).toBe(2);

    await reader.reload();
    await expect(reader.locator('.font-picker-value')).toHaveText('Spectral');
    await reader.getByRole('button', { name: 'Lịch sử phiên bản' }).click();
    const panel = reader.getByRole('dialog', { name: 'Lịch sử phiên bản' });
    await panel.locator('.history-version').first().click();
    await expect
      .poll(() =>
        panel
          .frameLocator('iframe')
          .locator('body')
          .evaluate((element) => getComputedStyle(element).fontFamily.toLowerCase()),
      )
      .toContain('spectral');
    const loadedFonts = await panel
      .frameLocator('iframe')
      .locator('body')
      .evaluate(async () => {
        const faces = await document.fonts.load('16px Spectral', 'Tiếng Việt có dấu');
        return faces.map((face) => face.status);
      });
    expect(loadedFonts.length).toBeGreaterThan(0);
    expect(loadedFonts.every((status) => status === 'loaded')).toBe(true);
    await selectHistoryVersion(panel, original.id);
    await expect
      .poll(() =>
        panel
          .frameLocator('iframe')
          .locator('body')
          .evaluate((element) => getComputedStyle(element).fontFamily.toLowerCase()),
      )
      .not.toContain('spectral');
    await panel.getByRole('button', { name: 'Khôi phục phiên bản này' }).click();
    await reader.getByRole('button', { name: 'Xác nhận khôi phục', exact: true }).click();
    await expect(author.locator('.font-picker-value')).toHaveText('Mặc định');
    await expect(reader.locator('.font-picker-value')).toHaveText('Mặc định');
    await firstContext.close();
    await secondContext.close();
  });

  test('căn lề đoạn văn và tiêu đề đồng bộ giữa các client, giữ trong lịch sử', async ({
    browser,
  }) => {
    const docName = `alignment-${Date.now()}`;
    const authorContext = await browser.newContext();
    const readerContext = await browser.newContext();
    const author = await authorContext.newPage();
    const reader = await readerContext.newPage();
    await author.goto(`${BASE_URL}?user=AlignAuthor&doc=${docName}`);
    await reader.goto(`${BASE_URL}?user=AlignReader&doc=${docName}`);
    await author.waitForSelector('.tiptap-editor');
    await reader.waitForSelector('.tiptap-editor');
    await author.locator('.tiptap-editor').click();
    await author.keyboard.type('Aligned paragraph');
    await expect(reader.locator('.tiptap-editor p')).toContainText('Aligned paragraph');

    for (const [label, cssValue] of [
      ['Căn giữa', 'center'],
      ['Căn phải', 'right'],
      ['Căn đều hai bên', 'justify'],
      ['Căn trái', 'left'],
    ] as const) {
      await author.getByRole('button', { name: label }).click();
      await expect(author.getByRole('button', { name: label })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(reader.locator('.tiptap-editor p')).toHaveCSS('text-align', cssValue);
    }

    await author.getByRole('button', { name: 'Tiêu đề 1' }).click();
    await author.getByRole('button', { name: 'Căn giữa' }).click();
    await expect(reader.locator('.tiptap-editor h1')).toHaveCSS('text-align', 'center');
    await reader.reload();
    await expect(reader.locator('.tiptap-editor h1')).toHaveCSS('text-align', 'center');

    const latestPreview = async () => {
      const response = await author.request.get(
        `${BASE_URL}/api/history?doc=${encodeURIComponent(docName)}`,
      );
      const id = ((await response.json()) as Array<{ id: string }>)[0]?.id;
      if (!id) return '';
      const preview = await reader.request.get(
        `${BASE_URL}/api/history/preview?doc=${encodeURIComponent(docName)}&id=${id}`,
      );
      return ((await preview.json()) as { html: string }).html;
    };
    await expect
      .poll(latestPreview, { timeout: 15000 })
      .toContain('<h1 style="text-align:center">');

    await author.locator('.tiptap-editor h1').click();
    await author.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowRight' : 'End');
    await author.keyboard.press('Enter');
    await author.keyboard.type('Another paragraph');
    await author.getByRole('button', { name: 'Căn phải' }).click();
    await author.locator('.tiptap-editor p').click();
    await author.keyboard.press(process.platform === 'darwin' ? 'Meta+a' : 'Control+a');
    for (const label of ['Căn trái', 'Căn giữa', 'Căn phải', 'Căn đều hai bên']) {
      await expect(author.getByRole('button', { name: label })).toHaveAttribute(
        'aria-pressed',
        'false',
      );
    }
    await authorContext.close();
    await readerContext.close();
  });

  test('hai tab định dạng Bold và Italic đồng thời khi offline rồi hội tụ', async ({ browser }) => {
    const docName = `format-conflict-${Date.now()}`;
    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    const page1 = await ctx1.newPage();
    const page2 = await ctx2.newPage();

    await page1.goto(`${BASE_URL}?user=BoldUser&doc=${docName}`);
    await page2.goto(`${BASE_URL}?user=ItalicUser&doc=${docName}`);
    await page1.waitForSelector('.tiptap-editor', { timeout: 15000 });
    await page2.waitForSelector('.tiptap-editor', { timeout: 15000 });

    await page1.locator('.tiptap-editor').click();
    await page1.keyboard.type('Hello World');
    await expect.poll(() => getEditorContent(page2), { timeout: 10000 }).toBe('Hello World');

    await page1.locator('.status-btn.disconnect').click();
    await page2.locator('.status-btn.disconnect').click();
    await expect(page1.locator('.status-btn.reconnect')).toBeVisible();
    await expect(page2.locator('.status-btn.reconnect')).toBeVisible();

    const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
    await page1.locator('.tiptap-editor').click();
    await page1.keyboard.press(`${mod}+a`);
    await page1.locator('.toolbar-btn[title*="In đậm"]').click();

    await page2.locator('.tiptap-editor').click();
    await page2.keyboard.press(`${mod}+a`);
    await page2.locator('.toolbar-btn[title*="In nghiêng"]').click();

    await page1.locator('.status-btn.reconnect').click();
    await page2.locator('.status-btn.reconnect').click();

    await expect
      .poll(() => page1.locator('.tiptap-editor strong').count(), { timeout: 10000 })
      .toBeGreaterThan(0);
    await expect
      .poll(() => page1.locator('.tiptap-editor em').count(), { timeout: 10000 })
      .toBeGreaterThan(0);
    await expect
      .poll(() => page2.locator('.tiptap-editor strong').count(), { timeout: 10000 })
      .toBeGreaterThan(0);
    await expect
      .poll(() => page2.locator('.tiptap-editor em').count(), { timeout: 10000 })
      .toBeGreaterThan(0);

    await ctx1.close();
    await ctx2.close();
  });

  test('hai tab xóa và chèn đồng thời khi offline rồi reconnect hội tụ', async ({ browser }) => {
    const docName = `delete-insert-${Date.now()}`;
    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    const page1 = await ctx1.newPage();
    const page2 = await ctx2.newPage();

    await page1.goto(`${BASE_URL}?user=Deleter&doc=${docName}`);
    await page2.goto(`${BASE_URL}?user=Inserter&doc=${docName}`);
    await page1.waitForSelector('.tiptap-editor', { timeout: 15000 });
    await page2.waitForSelector('.tiptap-editor', { timeout: 15000 });

    await page1.locator('.tiptap-editor').click();
    await page1.keyboard.type('ABCDEF');
    await expect.poll(() => getEditorContent(page2), { timeout: 10000 }).toBe('ABCDEF');

    await page1.locator('.status-btn.disconnect').click();
    await page2.locator('.status-btn.disconnect').click();

    // Tab 1 deletes 3 chars at end ("DEF") while Tab 2 appends "XYZ"
    await page1.locator('.tiptap-editor').click();
    await page1.keyboard.press('End');
    await page1.keyboard.press('Backspace');
    await page1.keyboard.press('Backspace');
    await page1.keyboard.press('Backspace');

    await page2.locator('.tiptap-editor').click();
    await page2.keyboard.press('End');
    await page2.keyboard.type('XYZ');

    await page1.locator('.status-btn.reconnect').click();
    await page2.locator('.status-btn.reconnect').click();

    await expect.poll(() => getEditorContent(page1), { timeout: 10000 }).toContain('XYZ');
    await expect
      .poll(async () => (await getEditorContent(page1)) === (await getEditorContent(page2)), {
        timeout: 10000,
      })
      .toBe(true);

    await ctx1.close();
    await ctx2.close();
  });

  test('undo của tab A không hoàn tác thao tác cộng tác của tab B', async ({ browser }) => {
    const docName = `selective-undo-${Date.now()}`;
    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    const page1 = await ctx1.newPage();
    const page2 = await ctx2.newPage();

    await page1.goto(`${BASE_URL}?user=AliceUndo&doc=${docName}`);
    await page2.goto(`${BASE_URL}?user=BobKeep&doc=${docName}`);
    await page1.waitForSelector('.tiptap-editor', { timeout: 15000 });
    await page2.waitForSelector('.tiptap-editor', { timeout: 15000 });

    await page1.locator('.tiptap-editor').click();
    await page1.keyboard.type('Alpha ');
    await expect.poll(() => getEditorContent(page2), { timeout: 10000 }).toContain('Alpha');

    await page2.locator('.tiptap-editor').click();
    await page2.keyboard.press('End');
    await page2.keyboard.type('Beta');
    await expect.poll(() => getEditorContent(page1), { timeout: 10000 }).toContain('Beta');

    await page1.locator('.toolbar-btn[title*="Hoàn tác"]').click();
    await expect.poll(() => getEditorContent(page1), { timeout: 10000 }).not.toContain('Alpha');
    await expect.poll(() => getEditorContent(page1), { timeout: 10000 }).toContain('Beta');
    await expect.poll(() => getEditorContent(page2), { timeout: 10000 }).not.toContain('Alpha');
    await expect.poll(() => getEditorContent(page2), { timeout: 10000 }).toContain('Beta');

    await ctx1.close();
    await ctx2.close();
  });

  test('cỡ chữ rich text được đồng bộ, giữ sau tải lại và giảm được', async ({ browser }) => {
    const docName = `font-size-${Date.now()}`;
    const context = await browser.newContext();
    const author = await context.newPage();
    const observer = await context.newPage();
    await author.goto(`${BASE_URL}?user=FontAuthor&doc=${docName}`);
    await observer.goto(`${BASE_URL}?user=FontObserver&doc=${docName}`);
    await author.waitForSelector('.tiptap-editor');
    await observer.waitForSelector('.tiptap-editor');
    await author.locator('.tiptap-editor').click();
    await author.keyboard.type('Sized text');
    await expect.poll(() => getEditorContent(observer)).toBe('Sized text');
    await author.keyboard.press(process.platform === 'darwin' ? 'Meta+a' : 'Control+a');
    await author.getByRole('button', { name: 'Tăng cỡ chữ' }).click();
    await expect(author.locator('.tiptap-editor span[style*="font-size: 17px"]')).toContainText(
      'Sized text',
    );
    await expect(observer.locator('.tiptap-editor span[style*="font-size: 17px"]')).toContainText(
      'Sized text',
    );

    await author.reload();
    await expect(author.locator('.tiptap-editor span[style*="font-size: 17px"]')).toContainText(
      'Sized text',
    );
    await author.locator('.tiptap-editor').click();
    await author.keyboard.press(process.platform === 'darwin' ? 'Meta+a' : 'Control+a');
    await author.getByRole('button', { name: 'Giảm cỡ chữ' }).click();
    await expect(author.locator('.tiptap-editor span[style*="font-size: 16px"]')).toContainText(
      'Sized text',
    );
    await expect(observer.locator('.tiptap-editor span[style*="font-size: 16px"]')).toContainText(
      'Sized text',
    );
    await context.close();
  });

  test('lịch sử tự cập nhật sau khi bản lưu đầu tiên và các bản tiếp theo hoàn tất', async ({
    page,
  }) => {
    await page.goto(`${BASE_URL}?user=Alice&doc=history-auto-refresh-${Date.now()}`);
    const editor = page.locator('.tiptap-editor');
    await expect(editor).toBeVisible();
    await page.getByRole('button', { name: 'Lịch sử phiên bản', exact: true }).click();
    await expect(page.locator('.history-empty')).toContainText('Chưa có phiên bản');

    await editor.fill('Phiên bản tự lưu đầu tiên');
    await expect(page.locator('.history-count')).toHaveText('1', { timeout: 15000 });
    await editor.fill('Phiên bản tự lưu thứ hai');
    await expect(page.locator('.history-count')).toHaveText('2', { timeout: 15000 });
  });

  test('xem trước, đổi tên người sửa và khôi phục phiên bản', async ({ page }) => {
    const docName = `history-preview-${Date.now()}`;
    await page.goto(`${BASE_URL}?user=Alice&doc=${docName}`);
    await page.waitForSelector('.tiptap-editor');
    await page.locator('.tiptap-editor').click();
    await page.keyboard.type('Phiên bản đầu');

    const history = async () => {
      const response = await page.request.get(
        `${BASE_URL}/api/history?doc=${encodeURIComponent(docName)}`,
      );
      return response.json() as Promise<Array<{ id: string; authors: string[] }>>;
    };
    await expect.poll(async () => (await history()).length, { timeout: 15000 }).toBe(1);
    const first = (await history())[0];
    expect(first.authors).toEqual(['Alice']);

    await page.getByRole('button', { name: /Đổi tên hiển thị/ }).click();
    await page.getByRole('textbox', { name: 'Tên hiển thị của bạn' }).fill('Alicia');
    await page.getByRole('textbox', { name: 'Tên hiển thị của bạn' }).press('Enter');
    await expect
      .poll(async () => (await history())[0].authors, { timeout: 10000 })
      .toEqual(['Alicia']);

    await page.locator('.tiptap-editor').click();
    await page.keyboard.press('End');
    await page.keyboard.type(' và nội dung mới');
    await expect.poll(async () => (await history()).length, { timeout: 15000 }).toBe(2);

    await page.getByRole('button', { name: 'Lịch sử phiên bản' }).click();
    const panel = page.getByRole('dialog', { name: 'Lịch sử phiên bản' });
    await expect(panel.locator('.history-count')).toHaveText('2');
    await selectHistoryVersion(panel, first.id);
    await expect(panel.frameLocator('iframe').locator('body')).toContainText('Phiên bản đầu');
    await expect(panel.frameLocator('iframe').locator('body')).not.toContainText('nội dung mới');
    const defaultPreviewFonts = await panel
      .frameLocator('iframe')
      .locator('body')
      .evaluate(async () => {
        const faces = await document.fonts.load('16px "Plus Jakarta Sans"', 'Tiếng Việt có dấu');
        return faces.map((face) => face.status);
      });
    expect(defaultPreviewFonts.length).toBeGreaterThan(0);
    expect(defaultPreviewFonts.every((status) => status === 'loaded')).toBe(true);
    await page.getByRole('button', { name: 'Chọn chủ đề giao diện' }).click();
    await page.getByRole('option', { name: /Dracula/ }).click();
    const paperColor = await panel
      .locator('.history-preview-frame')
      .evaluate((element) => getComputedStyle(element).backgroundColor);
    await expect
      .poll(() =>
        panel
          .frameLocator('iframe')
          .locator('body')
          .evaluate((element) => getComputedStyle(element).backgroundColor),
      )
      .toBe(paperColor);
    await panel.getByRole('button', { name: 'Xem toàn trang' }).click();
    const modal = page.getByRole('dialog', { name: /Bản xem trước \(Chỉ xem\)/ });
    await expect(modal).toBeVisible();
    await expect(modal.locator('.history-modal-title')).toContainText('Chỉ xem');
    await expect(modal.frameLocator('iframe').locator('body')).toContainText('Phiên bản đầu');
    await expect
      .poll(() =>
        modal
          .frameLocator('iframe')
          .locator('body')
          .evaluate((element) => getComputedStyle(element).backgroundColor),
      )
      .toBe(paperColor);
    await page.keyboard.press('Escape');
    await expect(modal).toBeHidden();
    await expect(panel.getByRole('button', { name: 'Xem toàn trang' })).toBeFocused();
    await panel.getByRole('button', { name: 'Khôi phục phiên bản này' }).click();
    await page.getByRole('button', { name: 'Xác nhận khôi phục', exact: true }).click();
    await expect.poll(() => getEditorContent(page), { timeout: 15000 }).toBe('Phiên bản đầu');
    await expect.poll(async () => (await history()).length, { timeout: 15000 }).toBe(3);
  });

  test('hai tab cùng trình duyệt giữ tác giả riêng và cập nhật tên cũ', async ({ browser }) => {
    const docName = `history-authors-${Date.now()}`;
    const context = await browser.newContext();
    const alice = await context.newPage();
    const bob = await context.newPage();
    await alice.goto(`${BASE_URL}?user=Alice&doc=${docName}`);
    await bob.goto(`${BASE_URL}?user=Bob&doc=${docName}`);
    await alice.waitForSelector('.tiptap-editor');
    await bob.waitForSelector('.tiptap-editor');
    const history = async () => {
      const response = await alice.request.get(
        `${BASE_URL}/api/history?doc=${encodeURIComponent(docName)}`,
      );
      return response.json() as Promise<Array<{ authors: string[] }>>;
    };

    await alice.locator('.tiptap-editor').click();
    await alice.keyboard.type('Alice wrote');
    await expect.poll(async () => (await history()).length, { timeout: 15000 }).toBe(1);
    await bob.locator('.tiptap-editor').click();
    await bob.keyboard.press('End');
    await bob.keyboard.type(' Bob added');
    await expect.poll(async () => (await history()).length, { timeout: 15000 }).toBe(2);
    expect((await history()).map((entry) => entry.authors)).toEqual([['Bob'], ['Alice']]);

    await alice.getByRole('button', { name: /Đổi tên hiển thị/ }).click();
    await alice.getByRole('textbox', { name: 'Tên hiển thị của bạn' }).fill('Alicia');
    await alice.getByRole('textbox', { name: 'Tên hiển thị của bạn' }).press('Enter');
    await expect
      .poll(async () => (await history()).map((entry) => entry.authors), { timeout: 10000 })
      .toEqual([['Bob'], ['Alicia']]);
    await context.close();
  });
});
