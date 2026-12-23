import { assertDatabaseReady } from '../infrastructure/database/readiness';
import { connectDatabase } from '../infrastructure/database/connection';
import { configuredMailSender } from '../infrastructure/mail/sender';
import { EmailOutbox } from '../infrastructure/mail/outbox';
import { createManagedAuth } from '../infrastructure/security/managedAuth';
import { managedAuthHttp } from '../infrastructure/security/authHttpAdapter';
import { PostgresAccessService } from '../infrastructure/security/postgresAccess';
import { PostgresWorkspaceService } from '../infrastructure/persistence/postgresWorkspace';
import { createServer, type CreateServerOptions } from './createServer';
import type { MailSender } from '../application/ports/mail';
import { DatabaseMaintenance } from '../infrastructure/database/maintenance';
import { aiEndpoint } from '../infrastructure/ai/aiEndpoint';

export async function createApplication(
  options: CreateServerOptions = {},
  env: NodeJS.ProcessEnv = process.env,
  sender?: MailSender,
) {
  if (!env.DATABASE_URL)
    throw new Error(
      'DATABASE_URL is required. Configure server/.env and run the database migrations.',
    );
  const { db, pool } = connectDatabase(env.DATABASE_URL);
  try {
    await assertDatabaseReady(db);
    const mail = new EmailOutbox(db, sender ?? configuredMailSender(env));
    const identity = createManagedAuth(db, mail, env);
    const access = new PostgresAccessService(db, identity, () => mail.wake());
    const workspace = new PostgresWorkspaceService(db, access);
    const maintenance = new DatabaseMaintenance(db);
    const runtime = createServer({
      ...options,
      aiServiceUrl: aiEndpoint(env.AI_SERVICE_URL),
      access,
      adminAuthorizer: access,
      workspace,
      onApiActivity: () => {
        maintenance.run();
        options.onApiActivity?.();
      },
      authRequest: managedAuthHttp(identity, db),
      authFeatures: {
        ai: !!env.AI_SERVICE_URL,
        managedAuth: true,
        google: identity.google,
        email: identity.mailConfigured,
        workspace: true,
        publicDemo: options.security?.publicDemo === true,
      },
      closeResources: async () => {
        await mail.close();
        await maintenance.close();
        await pool.end();
        await options.closeResources?.();
      },
    });
    mail.start();
    return { ...runtime, db, access, workspace, mail };
  } catch (error) {
    await pool.end();
    throw error;
  }
}
