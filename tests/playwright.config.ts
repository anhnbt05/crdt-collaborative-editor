import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  testIgnore: 'app-update.spec.ts',
  timeout: 30000,
  retries: 0,
  use: {
    baseURL: 'http://127.0.0.1:5173',
    headless: true,
    channel: process.env.PLAYWRIGHT_CHANNEL,
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      command: 'node node_modules/tsx/dist/cli.mjs ../tests/fixtures/legacyServer.ts',
      cwd: '../server',
      url: 'http://127.0.0.1:1234',
      timeout: 20000,
      reuseExistingServer: true,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 1000 },
    },
    {
      command: 'node node_modules/vite/bin/vite.js',
      cwd: '../client',
      url: 'http://127.0.0.1:5173',
      timeout: 20000,
      reuseExistingServer: true,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 1000 },
    },
  ],
});
