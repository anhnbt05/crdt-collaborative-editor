import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';

for (const width of [320, 1280]) {
  test(`table shortcuts insert next to the current cell at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/?doc=table-shortcuts-' + crypto.randomUUID());
    const row = page.getByRole('button', { name: 'Thêm hàng', exact: true });
    const column = page.getByRole('button', { name: 'Thêm cột', exact: true });
    await expect(row).toBeHidden();
    await page.getByRole('button', { name: 'Chèn bảng' }).click();
    const rows = page.locator('.tiptap-editor tr');
    await rows.nth(2).locator('td').last().click();
    await page.keyboard.insertText('Cuối');
    await rows.nth(1).locator('td').first().click();
    await row.click();
    await column.click();
    await column.click();
    await expect(rows).toHaveCount(4);
    await expect(rows.first().locator('th')).toHaveCount(5);
    await expect(rows.nth(3).locator('td').nth(4)).toHaveText('Cuối');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}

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
