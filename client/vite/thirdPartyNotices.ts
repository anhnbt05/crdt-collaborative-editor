import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

const root = fileURLToPath(new URL('../../', import.meta.url));

export function thirdPartyNotices(): Plugin {
  return {
    name: 'syncwrite-third-party-notices',
    buildStart() {
      execFileSync(process.execPath, ['scripts/third-party-notices.mjs'], {
        cwd: root,
        stdio: 'pipe',
        env: process.env,
      });
    },
  };
}
