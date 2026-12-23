import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Database } from '../database/connection';
import { emailOutbox } from '../database/schema';
import type { MailMessage, MailSender } from '../../application/ports/mail';
import type { AuthEmailLimits, AuthEmailQueue } from '../../application/ports/authEmails';

function delivery(message: MailMessage) {
  return {
    id: randomUUID(),
    recipient: message.to,
    subject: message.subject,
    content: { html: message.html, text: message.text },
  };
}

/** Durable deliveries: a lease recovers work after a crash. SMTP delivery is at least once. */
export class EmailOutbox implements AuthEmailQueue {
  private active: Promise<void> | undefined;
  private timer?: ReturnType<typeof setTimeout>;
  private stopping = false;
  private running = false;
  private wakeRequested = false;
  private lastCleanup = 0;
  constructor(
    private readonly db: Database,
    readonly sender: MailSender | undefined,
  ) {}
  get configured() {
    return !!this.sender;
  }

  async enqueue(message: MailMessage) {
    if (!this.sender) throw new Error('email-not-configured');
    await this.db.insert(emailOutbox).values(delivery(message));
    this.wake();
  }

  async enqueueAuthentication(message: MailMessage, limits: AuthEmailLimits) {
    if (!this.sender) throw new Error('email-not-configured');
    const recipient = message.to.trim().toLowerCase();
    const queued = await this.db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`auth-email:${recipient}`}, 0))`,
      );
      // Invitation rows have a document ID and do not consume the authentication quota.
      const result = await tx.execute(sql`select count(*)::int as count,
        coalesce(bool_or(created_at > now() - ${limits.cooldownSeconds} * interval '1 second'), false) as cooling_down
        from syncwrite.email_outbox where lower(recipient) = ${recipient} and document_id is null
        and created_at > now() - interval '24 hours'`);
      if (
        Number(result.rows[0]?.count) >= limits.maxPerDay ||
        result.rows[0]?.cooling_down === true
      )
        return false;
      await tx.insert(emailOutbox).values(delivery({ ...message, to: recipient }));
      return true;
    });
    if (queued) this.wake();
  }
  start() {
    if (!this.sender || this.running) return;
    this.running = true;
    void this.flush();
  }
  /** Every in-process producer calls this after its transaction commits. Empty queues do not poll. */
  wake() {
    if (!this.running || this.stopping) return;
    clearTimeout(this.timer);
    this.wakeRequested = true;
    void this.flush();
  }
  flush(): Promise<void> {
    if (this.active) return this.active;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.wakeRequested = false;
    let next: number | undefined;
    this.active = this.drain()
      .then((delay) => {
        next = delay;
      })
      .catch(() => {
        console.error('[mail] delivery deferred');
        next = 60_000;
      })
      .finally(() => {
        this.active = undefined;
        if (this.running && !this.stopping && (this.wakeRequested || next !== undefined)) {
          this.timer = setTimeout(
            () => void this.flush(),
            this.wakeRequested ? 0 : Math.min(next!, 2_147_483_647),
          );
          this.timer.unref();
        }
      });
    return this.active;
  }
  private async drain() {
    if (!this.sender) return;
    if (Date.now() - this.lastCleanup >= 86400_000) {
      await this.db.execute(
        sql`delete from syncwrite.email_outbox where created_at < now() - interval '7 days'`,
      );
      this.lastCleanup = Date.now();
    }
    for (let count = 0; count < 10 && !this.stopping; count++) {
      const job = await this.db.transaction(async (tx) => {
        const result =
          await tx.execute(sql`select id, available_at, attempts from syncwrite.email_outbox
          where status in ('pending', 'sending')
          order by available_at, created_at, id for update skip locked limit 1`);
        const id = result.rows[0]?.id as string | undefined;
        if (!id) return undefined;
        const due = new Date(result.rows[0].available_at as string | Date).getTime() - Date.now();
        if (due > 0) return { kind: 'scheduled' as const, delay: due };
        if (Number(result.rows[0].attempts) >= 5) {
          await tx
            .update(emailOutbox)
            .set({ status: 'failed', content: { html: '', text: '' } })
            .where(eq(emailOutbox.id, id));
          return { kind: 'exhausted' as const };
        }
        return (
          await tx
            .update(emailOutbox)
            .set({
              status: 'sending',
              attempts: sql`${emailOutbox.attempts} + 1`,
              availableAt: new Date(Date.now() + 120_000),
            })
            .where(eq(emailOutbox.id, id))
            .returning()
        )[0];
      });
      if (!job) return;
      if ('kind' in job) {
        if (job.kind === 'scheduled') return job.delay;
        continue;
      }
      try {
        await this.sender.send({ to: job.recipient, subject: job.subject, ...job.content });
        await this.db
          .update(emailOutbox)
          .set({ status: 'sent', content: { html: '', text: '' } })
          .where(
            and(
              eq(emailOutbox.id, job.id),
              eq(emailOutbox.status, 'sending'),
              eq(emailOutbox.attempts, job.attempts),
            ),
          );
      } catch {
        await this.db
          .update(emailOutbox)
          .set({
            status: job.attempts >= 5 ? 'failed' : 'pending',
            availableAt: new Date(Date.now() + 30_000 * 2 ** job.attempts),
            ...(job.attempts >= 5 ? { content: { html: '', text: '' } } : {}),
          })
          .where(
            and(
              eq(emailOutbox.id, job.id),
              eq(emailOutbox.status, 'sending'),
              eq(emailOutbox.attempts, job.attempts),
            ),
          );
      }
    }
    return this.stopping ? undefined : 0;
  }
  async close() {
    this.stopping = true;
    this.running = false;
    clearTimeout(this.timer);
    await this.active;
    await this.sender?.close?.();
  }
}
