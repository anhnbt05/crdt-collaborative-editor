import { assertDatabaseReady, assertSearchReady } from '../infrastructure/database/readiness';
import { connectDatabase } from '../infrastructure/database/connection';
import { configuredMailSender } from '../infrastructure/mail/sender';
import { EmailOutbox } from '../infrastructure/mail/outbox';
import { AuthenticationEmails } from '../application/services/authenticationEmails';
import { PostgresAuthEmailAccounts } from '../infrastructure/security/authEmailAccounts';
import { signInGuideEmail, verificationEmail } from '../infrastructure/mail/messages';
import { createManagedAuth } from '../infrastructure/security/managedAuth';
import { managedAuthHttp } from '../infrastructure/security/authHttpAdapter';
import { PostgresAccessService } from '../infrastructure/security/postgresAccess';
import { PostgresWorkspaceService } from '../infrastructure/persistence/postgresWorkspace';
import { PostgresWorkspaceBackgrounds } from '../infrastructure/persistence/postgresWorkspaceBackgrounds';
import { createServer, type CreateServerOptions } from './createServer';
import type { MailSender } from '../application/ports/mail';
import { DatabaseMaintenance } from '../infrastructure/database/maintenance';
import { PostgresDocumentSearch } from '../infrastructure/ai/documentSearch';
import { aiEndpoint } from '../infrastructure/ai/aiEndpoint';
import { configuredDocumentSearch } from './documentSearch';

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
    const authEmails = new AuthenticationEmails(mail, new PostgresAuthEmailAccounts(db), {
      verification: verificationEmail,
      signInGuide: signInGuideEmail,
    });
    const identity = createManagedAuth(db, authEmails, env);
    const access = new PostgresAccessService(db, identity, () => mail.wake());
    const workspace = new PostgresWorkspaceService(db, access);
    const createHybridDocumentSearch = options.createHybridDocumentSearch ?? configuredDocumentSearch(db, access, env);
    if (createHybridDocumentSearch) await assertSearchReady(db);
    const maintenance = new DatabaseMaintenance(db);
    const runtime = createServer({
      ...options,
      aiServiceUrl: aiEndpoint(env.AI_SERVICE_URL),
      access,
      adminAuthorizer: access,
      workspace,
      createHybridDocumentSearch,
      createWorkspaceBackgroundStore: options.createWorkspaceBackgroundStore
        ?? (legacy => new PostgresWorkspaceBackgrounds(db, legacy)),
      createDocumentSearch: options.createDocumentSearch
        ?? (load => new PostgresDocumentSearch(db, load)),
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
