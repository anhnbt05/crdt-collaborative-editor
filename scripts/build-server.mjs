import { build } from 'esbuild';
import { cp } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const server = fileURLToPath(new URL('../server/', import.meta.url));
await build({
  absWorkingDir: server,
  entryPoints: {
    server: 'src/index.ts',
    migrate: 'src/tools/migrateDatabase.ts',
    'backfill-search': 'src/tools/backfillDocumentSearch.ts',
    'import-legacy': 'src/tools/importLegacyAccess.ts',
    'assign-owner': 'src/tools/assignLegacyOwner.ts',
    'provision-admin': 'src/tools/provisionAdministrator.ts',
  },
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  banner: {
    js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
  },
  outdir: 'dist',
  outExtension: { '.js': '.mjs' },
});
await cp(resolve(server, 'drizzle'), resolve(server, 'dist/drizzle'), { recursive: true });
console.log('Built server, database migration and legacy import tools.');
