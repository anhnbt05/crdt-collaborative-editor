import { readFile } from 'node:fs/promises';

const read = async (path) => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));
const root = await read('../package.json');
const client = await read('../client/package.json');

if (root.pnpm.overrides.vite !== '$vite') {
  throw new Error('Reference the root Vite dependency with pnpm.overrides.vite = $vite.');
}
if (root.devDependencies.vite !== client.devDependencies.vite) {
  throw new Error('Update the root and client Vite versions together, then run pnpm install.');
}
console.log('Dependency declarations are consistent.');
