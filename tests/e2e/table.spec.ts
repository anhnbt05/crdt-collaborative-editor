import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';

test('deleting columns fills the available width immediately and on peers', async ({ page, context }) => {
  await page.goto('/?doc=table-width-' + crypto.randomUUID());
  const peer = await context.newPage();
  await peer.goto(page.url());
  await page.getByRole('button', { name: 'Chèn bảng' }).click();
  for (const count of [3, 2, 1]) {
    if (count < 3) {
      await page.locator('.tiptap-editor td').first().click();
      await page.getByRole('button', { name: 'Chỉnh sửa bảng' }).click();
      await page.getByRole('button', { name: 'Xóa cột' }).click();
    }
    for (const tab of [page, peer]) {
      const table = tab.locator('.tiptap-editor table');
      await expect(table.locator('th')).toHaveCount(count);
      const gap = await table.evaluate(el => {
        const last = el.querySelector('th:last-child')!;
        return el.parentElement!.getBoundingClientRect().right - last.getBoundingClientRect().right;
      });
      expect(Math.abs(gap)).toBeLessThan(2);
    }
  }
});

test('the cursor below a table is vertical and typing starts a paragraph', async ({ page }) => {
  await page.goto('/?doc=table-cursor-' + crypto.randomUUID());
  await page.getByRole('button', { name: 'Chèn bảng' }).click();
  const box = (await page.locator('.tiptap-editor table').boundingBox())!;
  await page.mouse.click(box.x + 5, box.y + box.height + 20);
  const cursor = page.locator('.ProseMirror-gapcursor');
  await expect(cursor).toBeAttached();
  const size = await cursor.evaluate(el => {
    const style = getComputedStyle(el, '::after');
    return { width: parseFloat(style.width), height: parseFloat(style.height) };
  });
  expect(size.height).toBeGreaterThan(12);
  expect(size.width).toBeLessThanOrEqual(2);
  await page.keyboard.type('After');
  await expect(page.locator('.tiptap-editor > p')).toHaveText('After');
});

test('hovering table dividers inserts at the pointed boundary, independent of the selection', async ({ page }) => {
  await page.goto('/?doc=table-hover-' + crypto.randomUUID());
  await page.getByRole('button', { name: 'Chèn bảng' }).click();
  const rows = page.locator('.tiptap-editor tr');
  const row = page.getByRole('button', { name: 'Thêm hàng', exact: true });
  const column = page.getByRole('button', { name: 'Thêm cột', exact: true });
  const last = rows.last().locator('td').last();
  await last.click();
  await page.keyboard.insertText('Cuối');
  const first = rows.nth(1).locator('td').first();
  await first.click();
  await page.keyboard.insertText('Đầu');
  await rows.nth(1).locator('td').nth(1).click();
  await page.keyboard.insertText('Giữa');
  await last.click();
  await expect(row).toHaveCount(0);
  await expect(column).toHaveCount(0);

  const box = (await first.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height - 1);
  await expect(row).toBeVisible();
  await page.mouse.move(box.x - 8, box.y + box.height, { steps: 20 });
  await row.click();
  await expect(rows).toHaveCount(4);
  await expect(rows.nth(1).locator('td').first()).toHaveText('Đầu');
  await expect(rows.nth(2)).toHaveText('');
  await expect(last).toHaveText('Cuối');

  const header = (await rows.first().locator('th').first().boundingBox())!;
  await page.mouse.move(header.x + header.width - 1, header.y + header.height / 2);
  await expect(column).toBeVisible();
  await page.mouse.move(header.x + header.width, header.y - 8, { steps: 12 });
  await column.click();
  await expect(rows.first().locator('th')).toHaveCount(4);
  await expect(first).toHaveText('Đầu');
  await expect(rows.nth(1).locator('td').nth(1)).toHaveText('');
  await expect(rows.nth(1).locator('td').nth(2)).toHaveText('Giữa');
  await expect(last).toHaveText('Cuối');
  await expect(column).toHaveCount(0);
  await expect(page.locator('.toolbar .table-insert-button')).toHaveCount(0);
});

test('insertion guides follow the table margins and disappear when leaving a divider', async ({ page }) => {
  await page.goto('/?doc=table-margins-' + crypto.randomUUID());
  await page.getByRole('button', { name: 'Chèn bảng' }).click();
  const cell = page.locator('.tiptap-editor th').first();
  const box = (await cell.boundingBox())!;
  await page.mouse.move(box.x - 10, box.y + box.height);
  await expect(page.getByRole('button', { name: 'Thêm hàng', exact: true })).toBeVisible();
  await cell.hover();
  await expect(page.locator('.table-insert-guide')).toHaveCount(0);
  await page.mouse.move(box.x + box.width, box.y - 10);
  await expect(page.getByRole('button', { name: 'Thêm cột', exact: true })).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(page.locator('.table-insert-guide')).toHaveCount(0);
});

test('narrow screens keep table actions accessible from the menu', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/?doc=table-menu-' + crypto.randomUUID());
  await page.getByRole('button', { name: 'Chèn bảng' }).click();
  const rows = page.locator('.tiptap-editor tr');
  await rows.nth(1).locator('td').first().click();
  for (const name of ['Thêm hàng phía trên', 'Thêm cột bên trái']) {
    await page.getByRole('button', { name: 'Chỉnh sửa bảng' }).click();
    await page.getByRole('button', { name }).click();
  }
  await expect(rows).toHaveCount(4);
  await expect(rows.first().locator('th')).toHaveCount(4);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('tables sync, align by paragraph, export and retain edits', async ({ page, context }) => {
  await page.goto('/?doc=table-' + crypto.randomUUID());
  const peer = await context.newPage();
  await peer.goto(page.url());
  await expect(peer.locator('.tiptap-editor')).toBeVisible();
  await page.getByRole('button', { name: 'Chèn bảng' }).click();
  const table = page.locator('.tiptap-editor table');
  await expect(table.locator('th')).toHaveCount(3);
  await expect(page.locator('.editor-empty-hint')).toBeHidden();
  await table.locator('th').first().click();
  await page.keyboard.insertText('Tên');
  await page.getByRole('button', { name: 'Căn giữa', exact: true }).click();
  const cell = table.locator('td').first();
  await cell.click();
  await page.keyboard.insertText('A | B');
  await page.getByRole('button', { name: 'Căn phải', exact: true }).click();
  await expect(cell).toHaveCSS('vertical-align', 'middle');
  await expect(cell.locator('p')).toHaveCSS('text-align', 'right');
  await page.getByRole('button', { name: 'Chỉnh sửa bảng' }).click();
  await page.getByRole('button', { name: 'Thêm hàng phía dưới' }).click();
  await expect(peer.locator('.tiptap-editor tr')).toHaveCount(4);
  await expect(peer.locator('td p').first()).toHaveCSS('text-align', 'right');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Tải Markdown' }).click();
  const markdown = await readFile(await (await download).path(), 'utf8');
  expect(markdown).toContain('| Tên |  |  |\n| :---: | --- | --- |\n| A \\| B |');
  await page.reload();
  await expect(cell).toHaveText('A | B');
  await cell.click();
  await page.getByRole('button', { name: 'Chỉnh sửa bảng' }).click();
  await page.getByRole('button', { name: 'Xóa bảng' }).click();
  await expect(peer.locator('table')).toHaveCount(0);
  await expect(page.locator('.editor-empty-hint')).toBeVisible();
});
