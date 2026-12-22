import { expect, test } from '@playwright/test';

declare global {
  interface Window {
    navigationHarness: {
      read: () => { name: string; title: string };
      open: (name: string) => void;
      deferTitle: () => void;
      deliverTitle: (title: string) => void;
      dispose: () => void;
    };
  }
}

test('late editor metadata cannot overwrite the title after Back or Forward', async ({ page }) => {
  await page.goto('/?doc=navigation-first');
  await page.evaluate(async () => {
    const fixture = '/e2e/sessionNavigation.ts';
    const { mountNavigationHarness } = await import(/* @vite-ignore */ fixture);
    window.navigationHarness = mountNavigationHarness();
    window.navigationHarness.open('navigation-second');
    window.navigationHarness.deferTitle();
  });
  await page.goBack();
  await expect.poll(() => page.evaluate(() => window.navigationHarness.read().name)).toBe('navigation-first');
  await page.evaluate(() => window.navigationHarness.deliverTitle('Late second document title'));
  expect(await page.evaluate(() => window.navigationHarness.read())).toEqual({
    name: 'navigation-first', title: 'navigation-first',
  });
  await page.evaluate(() => window.navigationHarness.deferTitle());
  await page.goForward();
  await expect.poll(() => page.evaluate(() => window.navigationHarness.read().name)).toBe('navigation-second');
  await page.evaluate(() => window.navigationHarness.deliverTitle('Late first document title'));
  expect(await page.evaluate(() => window.navigationHarness.read())).toEqual({
    name: 'navigation-second', title: 'navigation-second',
  });
  await page.evaluate(() => {
    window.navigationHarness.deferTitle();
    window.navigationHarness.deliverTitle('Current second document title');
  });
  expect(await page.evaluate(() => window.navigationHarness.read().title)).toBe('Current second document title');
  await page.evaluate(() => window.navigationHarness.dispose());
});
