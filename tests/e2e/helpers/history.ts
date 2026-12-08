import { expect, type Locator } from '@playwright/test';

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
