import { test, expect } from '@playwright/test';

for (const format of [
  { label: 'In đậm', tag: 'strong', shortcut: 'ControlOrMeta+b' },
  { label: 'In nghiêng', tag: 'em', shortcut: 'ControlOrMeta+i' },
]) {
  for (const keyboard of [false, true]) {
    test(`${format.label} remains selected while a peer types (${keyboard ? 'keyboard' : 'toolbar'})`, async ({ page, context }) => {
      const url = '/?doc=format-concurrent-' + crypto.randomUUID();
      await page.goto(url);
      await page.locator('.tiptap-editor').fill('Alice\nBob');
      const peer = await context.newPage();
      await peer.goto(url);
      await expect(peer.locator('.tiptap-editor p')).toHaveCount(2);
      await peer.locator('.tiptap-editor').click();
      await peer.keyboard.press('Control+End');
      if (keyboard) await peer.keyboard.press(format.shortcut);
      else await peer.getByRole('button', { name: format.label, exact: true }).click();
      await expect(peer.getByRole('button', { name: format.label, exact: true })).toHaveAttribute('aria-pressed', 'true');
      await page.bringToFront();
      await page.locator('.tiptap-editor p').first().click();
      await page.keyboard.press('Home');
      await page.keyboard.type('typing continuously ', { delay: 25 });
      await expect(peer.locator('.tiptap-editor p').first()).toContainText('typing continuously');
      await expect(peer.getByRole('button', { name: format.label, exact: true })).toHaveAttribute('aria-pressed', 'true');
      await peer.bringToFront();
      await peer.keyboard.type(' formatted');
      await expect(peer.locator('.tiptap-editor ' + format.tag)).toHaveText(' formatted');
      await expect(page.locator('.tiptap-editor ' + format.tag)).toHaveText(' formatted');
      // Explicitly switching the mark off must also survive incoming changes.
      await peer.getByRole('button', { name: format.label, exact: true }).click();
      await page.bringToFront();
      await page.keyboard.type('more remote text ', { delay: 25 });
      await expect(peer.locator('.tiptap-editor p').first()).toContainText('more remote text');
      await expect(peer.getByRole('button', { name: format.label, exact: true })).toHaveAttribute('aria-pressed', 'false');
      await peer.bringToFront();
      await peer.keyboard.type(' plain');
      await expect(peer.locator('.tiptap-editor ' + format.tag)).toHaveText(' formatted');
    });
  }
}

test('font size and combined marks survive peer updates and still reset when the local cursor moves', async ({ page, context }) => {
  const url = '/?doc=combined-format-' + crypto.randomUUID();
  await page.goto(url);
  await page.locator('.tiptap-editor').fill('Alice\nBob');
  const peer = await context.newPage();
  await peer.goto(url);
  await expect(peer.locator('.tiptap-editor p')).toHaveCount(2);
  await peer.locator('.tiptap-editor p').last().click();
  await peer.keyboard.press('End');
  await peer.getByRole('button', { name: 'In đậm', exact: true }).click();
  await peer.getByRole('button', { name: 'In nghiêng', exact: true }).click();
  await peer.getByRole('button', { name: 'Tăng cỡ chữ', exact: true }).click();
  await page.bringToFront();
  await page.locator('.tiptap-editor p').first().click();
  await page.keyboard.type(' remote', { delay: 20 });
  await expect(peer.locator('.tiptap-editor p').first()).toContainText('remote');
  await expect(peer.locator('.font-size-value')).toHaveText('17px');
  await peer.bringToFront();
  await peer.keyboard.type(' styled');
  await expect(peer.locator('.tiptap-editor strong em, .tiptap-editor em strong')).toHaveText(' styled');
  await expect(peer.locator('.tiptap-editor span[style*="font-size"]')).toHaveCSS('font-size', '17px');
  await peer.locator('.tiptap-editor p').first().click();
  await expect(peer.getByRole('button', { name: 'In đậm', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await expect(peer.getByRole('button', { name: 'In nghiêng', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await expect(peer.locator('.font-size-value')).toHaveText('16px');
});
