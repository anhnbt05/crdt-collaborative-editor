import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { connectDatabase } from '../infrastructure/database/connection';
import { loadLocalEnvironment } from '../bootstrap/environment';

loadLocalEnvironment();
async function main() {
  const url = process.env.DATABASE_DIRECT_URL;
  if (!url) throw new Error('DATABASE_DIRECT_URL is required for migrations');
  const { db, pool } = connectDatabase(url);
  try {
    const migrationsFolder = resolve(
      [
        fileURLToPath(new URL('./drizzle', import.meta.url)),
        'drizzle',
        'server/drizzle',
        'server/dist/drizzle',
        'dist/drizzle',
      ].find(existsSync) || 'drizzle',
    );
    await migrate(db, { migrationsFolder, migrationsSchema: 'syncwrite_migrations' });
    console.log('Database migrations applied.');
  } finally {
    await pool.end();
  }
}
main().catch(() => {
  console.error(
    'Database migration failed. Check connection and migration configuration privately.',
  );
  process.exitCode = 1;
});
