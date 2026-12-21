import { randomBytes } from 'node:crypto';
import { loadLocalEnvironment } from '../bootstrap/environment';
import { connectDatabase } from '../infrastructure/database/connection';
import { provisionAdministrator } from '../infrastructure/database/provisionAdministrator';

loadLocalEnvironment();
async function main() {
  if (!process.env.DATABASE_DIRECT_URL) throw new Error('missing-database');
  const username = process.argv.slice(2).find((value) => !value.startsWith('--')) || 'admin';
  const password =
    process.env.SYNCWRITE_ADMIN_PASSWORD || `Aa1!${randomBytes(18).toString('base64url')}`;
  const { db, pool } = connectDatabase(process.env.DATABASE_DIRECT_URL);
  try {
    const result = await provisionAdministrator(db, {
      username,
      password,
      resetPassword: process.argv.includes('--reset-password'),
    });
    console.log(
      JSON.stringify({
        username: result.username,
        created: result.created,
        passwordChanged: result.passwordChanged,
        ...(result.passwordChanged
          ? { password }
          : {
              message:
                'Existing password preserved. Use --reset-password to replace it explicitly.',
            }),
      }),
    );
  } finally {
    await pool.end();
  }
}
main().catch(() => {
  console.error(
    'Administrator provisioning failed. Check database migrations, username conflicts and private configuration.',
  );
  process.exitCode = 1;
});
