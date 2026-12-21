import type { Account } from '../../../../shared/access';

/** A fresh account-session check for privileged system operations. */
export interface AdministratorAuthorizer {
  requireAdministrator(cookie: string): Promise<Account>;
}
