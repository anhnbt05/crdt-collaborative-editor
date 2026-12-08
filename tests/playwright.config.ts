import { defineConfig } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dataDirectory = mkdtempSync(join(tmpdir(), 'syncwrite-e2e-'));

export default defineConfig({
  testDir: './e2e',
  testIgnore: 'app-update.spec.ts',
  timeout: 30000,
  retries: 0,
  workers: process.env.CI ? 2 : 3,
  outputDir: 'test-results/e2e',
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report/e2e' }]],
  use: {
    baseURL: 'http://127.0.0.1:5173',
    headless: true,
    channel: process.env.PLAYWRIGHT_CHANNEL,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'node node_modules/tsx/dist/cli.mjs src/index.ts',
      cwd: '../server',
      env: { CRDT_DATA_DIR: dataDirectory, NODE_ENV: 'testing' },
      url: 'http://127.0.0.1:1234/healthz',
      timeout: 20000,
      reuseExistingServer: !process.env.CI,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 1000 },
    },
    {
      command: 'node node_modules/vite/bin/vite.js',
      cwd: '../client',
      url: 'http://127.0.0.1:5173',
      timeout: 20000,
      reuseExistingServer: !process.env.CI,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 1000 },
    },
  ],
});
