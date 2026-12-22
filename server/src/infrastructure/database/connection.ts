import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema';

export function connectDatabase(connectionString: string) {
  const url = new URL(connectionString);
  if (url.searchParams.get('sslmode') === 'require') url.searchParams.set('sslmode', 'verify-full');
  const config: pg.PoolConfig & { enableChannelBinding: boolean } = {
    connectionString: url.toString(),
    max: 5,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 30_000,
    enableChannelBinding: true,
  };
  const pool = new pg.Pool(config);
  // Driver errors can contain credentials and SQL. Log only a stable category.
  pool.on('error', () => console.error('[database] connection unavailable'));
  return { pool, db: drizzle(pool, { schema }) };
}
export type Database = ReturnType<typeof connectDatabase>['db'];
