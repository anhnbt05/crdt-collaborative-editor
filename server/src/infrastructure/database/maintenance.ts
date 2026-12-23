import { sql } from 'drizzle-orm';
import type { Database } from './connection';

/** Bounded expiry cleanup runs on application activity, never on an idle polling timer. */
export class DatabaseMaintenance {
  private nextRun = 0;
  private active?: Promise<void>;
  private stopping = false;
  constructor(private readonly db: Database) {}
  run() {
    if (this.stopping || this.active || Date.now() < this.nextRun) return;
    this.nextRun = Date.now() + 86400_000;
    this.active = (async () => {
      const sessions = await this.db
        .execute(sql`delete from syncwrite.sessions where id in
        (select id from syncwrite.sessions where expires_at < now() order by expires_at limit 1000)`);
      const tokens = await this.db
        .execute(sql`delete from syncwrite.verifications where id in
        (select id from syncwrite.verifications where expires_at < now() order by expires_at limit 1000)`);
      const receipts = await this.db
        .execute(sql`delete from syncwrite.ai_sharing_receipts where (actor_id, action_id) in
        (select actor_id, action_id from syncwrite.ai_sharing_receipts where expires_at < now() order by expires_at limit 1000)`);
      if (
        (sessions.rowCount || 0) >= 1000 ||
        (tokens.rowCount || 0) >= 1000 ||
        (receipts.rowCount || 0) >= 1000
      )
        this.nextRun = Date.now() + 1000;
    })()
      .catch(() => {
        this.nextRun = Date.now() + 60_000;
        console.error('[database] Expiry cleanup deferred.');
      })
      .finally(() => {
        this.active = undefined;
      });
  }
  async close() {
    this.stopping = true;
    await this.active;
  }
}
