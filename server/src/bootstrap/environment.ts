import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadEnvFile } from 'node:process';

/** Load local settings without replacing values supplied by the deployment environment. */
export function loadLocalEnvironment(directory = process.cwd()) {
  const file = resolve(directory, '.env');
  if (existsSync(file)) loadEnvFile(file);
}
