import { readFileSync } from 'node:fs';
import { assertReleaseIdentity } from './lib/release.mjs';

if (process.argv.length !== 5) {
  throw new Error('Usage: node verify-release.mjs MANIFEST_FILE FULL_COMMIT_SHA HOSTNAME');
}
const [file, commit, hostname] = process.argv.slice(2);
assertReleaseIdentity(JSON.parse(readFileSync(file, 'utf8')), commit, hostname);
