import { defineConfig } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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
  webServer: {
    command: 'node node_modules/tsx/dist/cli.mjs src/index.ts',
    cwd: '../server',
    env: { CRDT_DATA_DIR: mkdtempSync(join(tmpdir(), 'crdt-pwa-server-')) },
    url: 'http://127.0.0.1:1234',
    reuseExistingServer: true,
    timeout: 20000,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 1000 },
  },
});
