import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 30000,
  retries: 0,
  use: {
    baseURL: 'http://127.0.0.1:5173',
    headless: true,
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      command: 'pnpm run dev:server',
      cwd: '..',
      url: 'http://127.0.0.1:1234',
      timeout: 20000,
      reuseExistingServer: true,
    },
    {
      command: 'pnpm run dev:client',
      cwd: '..',
      url: 'http://127.0.0.1:5173',
      timeout: 20000,
      reuseExistingServer: true,
    },
  ],
});
