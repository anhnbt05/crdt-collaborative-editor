import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  testMatch: 'app-update.spec.ts',
  workers: 1,
  timeout: 60000,
  use: {
    headless: true,
    channel: process.env.PLAYWRIGHT_CHANNEL,
    screenshot: 'only-on-failure',
  },
});
