import { eq, sql } from 'drizzle-orm';
import type { AuthEmailAccounts } from '../../application/ports/authEmails';
import type { Database } from '../database/connection';
import { account } from '../database/schema';

export class PostgresAuthEmailAccounts implements AuthEmailAccounts {
  constructor(private readonly db: Database) {}

  async signInMethods(userId: string) {
    const methods = await this.db
      .select({
        provider: account.providerId,
        hasPassword: sql<boolean>`${account.password} is not null`,
      })
      .from(account)
      .where(eq(account.userId, userId));
    return {
      google: methods.some((method) => method.provider === 'google'),
      password: methods.some((method) => method.provider === 'credential' && method.hasPassword),
    };
  }
}
