import { defineConfig } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dataDirectory = mkdtempSync(join(tmpdir(), 'syncwrite-e2e-'));
const serverPort = Number(process.env.E2E_SERVER_PORT || 1234);
const clientPort = Number(process.env.E2E_CLIENT_PORT || 5173);

export default defineConfig({
  testDir: './e2e',
  testIgnore: 'app-update.spec.ts',
  timeout: 30000,
  retries: 0,
  workers: process.env.CI ? 2 : 3,
  outputDir: 'test-results/e2e',
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report/e2e' }]],
  use: {
    baseURL: `http://127.0.0.1:${clientPort}`,
    headless: true,
    channel: process.env.PLAYWRIGHT_CHANNEL,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'node node_modules/tsx/dist/cli.mjs src/index.ts',
      cwd: '../server',
      env: { CRDT_DATA_DIR: dataDirectory, CRDT_PORT: String(serverPort), NODE_ENV: 'testing' },
      url: `http://127.0.0.1:${serverPort}/healthz`,
      timeout: 20000,
      reuseExistingServer: !process.env.CI,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 1000 },
    },
    {
      command: `node node_modules/vite/bin/vite.js --port ${clientPort} --strictPort`,
      cwd: '../client',
      // A second Vite server must not replace the running editor's optimized chunks.
      env: { CRDT_PORT: String(serverPort), E2E_CLIENT_PORT: String(clientPort) },
      url: `http://127.0.0.1:${clientPort}`,
      timeout: 20000,
      reuseExistingServer: !process.env.CI,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 1000 },
    },
  ],
});
