import { resolve } from 'node:path';
import { loadLocalEnvironment } from '../bootstrap/environment';
import { connectDatabase } from '../infrastructure/database/connection';
import { importLegacyAccess } from '../infrastructure/database/importLegacyAccess';

loadLocalEnvironment();
async function main() {
  if (!process.env.DATABASE_DIRECT_URL || !process.argv[2])
    throw new Error('DATABASE_DIRECT_URL and the access.json path are required');
  const { db, pool } = connectDatabase(process.env.DATABASE_DIRECT_URL);
  try {
    console.log(
      JSON.stringify(
        await importLegacyAccess(db, resolve(process.argv[2]), process.argv.includes('--apply')),
      ),
    );
  } finally {
    await pool.end();
  }
}
main().catch(() => {
  console.error(
    'Legacy import failed. Source files are unchanged. Review identity conflicts and database configuration privately.',
  );
  process.exitCode = 1;
});
