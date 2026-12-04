import { execFileSync } from 'node:child_process';
import { version } from '../package.json';

export function appRelease(mode: string) {
  let buildId = process.env.APP_BUILD_ID?.trim();
  if (!buildId) {
    try {
      buildId = execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], { encoding: 'utf8' }).trim();
      const changes = execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim();
      if (changes) buildId += '-dirty';
    } catch {
      buildId = '';
    }
  }
  return { version, buildId, development: mode !== 'production' };
}
