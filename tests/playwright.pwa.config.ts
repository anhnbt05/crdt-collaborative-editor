import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  testMatch: 'app-update.spec.ts',
  workers: 1,
  outputDir: 'test-results/pwa',
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report/pwa' }]],
  timeout: 60000,
  use: {
    headless: true,
    channel: process.env.PLAYWRIGHT_CHANNEL,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
});
