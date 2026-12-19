import type { Page } from '@playwright/test';

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aHHsAAAAASUVORK5CYII=';

export async function pasteImage(page: Page, type = 'image/png', size?: number, count = 1) {
  await page.locator('.tiptap-editor').focus();
  await page.evaluate(({ png, type, size, count }) => {
    const bytes = size ? new Uint8Array(size) : Uint8Array.from(atob(png), (character) => character.charCodeAt(0));
    const clipboardData = new DataTransfer();
    for (let index = 0; index < count; index += 1) clipboardData.items.add(new File([bytes], 'clipboard-' + index + '.png', { type }));
    document.querySelector('.tiptap-editor')!.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  }, { png, type, size, count });
}
