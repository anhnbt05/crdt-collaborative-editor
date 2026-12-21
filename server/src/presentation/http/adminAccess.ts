import type { IncomingMessage } from 'node:http';
import { RequestError } from '../security/requestSecurity';
import type { AdministratorAuthorizer } from '../../application/ports/administrator';

/** HTTP cookie adapter; system-role policy belongs to the account authorizer. */
export class AdminAccess {
  constructor(private readonly authorizer?: AdministratorAuthorizer) {}
  async require(request: IncomingMessage) {
    if (!this.authorizer) throw new RequestError(404, 'admin-disabled');
    return this.authorizer.requireAdministrator(request.headers.cookie || '');
  }
}
