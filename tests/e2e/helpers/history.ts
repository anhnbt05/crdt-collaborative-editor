import { readFile } from 'node:fs/promises';
import { expect, type Locator, type Page } from '@playwright/test';

export async function openDocument(page: Page, doc: string, user = 'Alice') {
  await page.goto('/?' + new URLSearchParams({ doc, user }));
  await expect(page.locator('.tiptap-editor')).toBeVisible();
  await expect(page.locator('.sync-badge')).toContainText('Đã đồng bộ');
}

export async function openHistoryPanel(page: Page) {
  const more = page.getByRole('button', { name: 'Công cụ khác', exact: true });
  if (await more.isVisible()) await more.click();
  await page.getByRole('button', { name: 'Lịch sử phiên bản', exact: true }).click();
  return page.getByRole('dialog', { name: 'Lịch sử phiên bản', exact: true });
}

/** Select an immutable snapshot even when it belongs to a collapsed time group. */
export async function selectHistoryVersion(panel: Locator, id: string) {
  const version = panel.locator(`[data-version-id="${id}"]`);
  await expect(panel.locator('.history-group').first()).toBeVisible();
  if (await version.count() === 0) {
    for (const group of await panel.locator('.history-group').all()) {
      const trigger = group.locator('.history-group-trigger');
      if (await trigger.getAttribute('aria-expanded') !== 'true') {
        await trigger.click();
        await expect(trigger).toHaveAttribute('aria-expanded', 'true');
      }
      if (await version.count() > 0) break;
    }
  }
  await expect(version).toBeVisible();
  await version.click();
}

export async function editorText(page: Page) {
  return page.locator('.tiptap-editor').evaluate((element) => {
    const copy = element.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('.collaboration-cursor__caret').forEach((caret) => caret.remove());
    return copy.textContent;
  });
}

export async function downloadBackup(page: Page, number = 1) {
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: `Tải bản sao lưu ${number} (.md)`, exact: true }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.md$/);
  return readFile(await file.path(), 'utf8');
}
