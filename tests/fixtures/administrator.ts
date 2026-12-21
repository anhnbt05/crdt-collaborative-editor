import type { Account } from '../../shared/access';
import type { AdministratorAuthorizer } from '../../server/src/application/ports/administrator';
import { RequestError } from '../../server/src/domain/requestError';

/** Isolated filesystem fixtures inject this authorizer; real SQL/session coverage lives separately. */
export const administrator: Account = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 'synthetic-admin@syncwrite.invalid',
  name: 'Test administrator',
  username: 'admin',
  systemRole: 'admin',
};
export const administratorCookie = 'syncwrite-test-admin=authenticated';
export const administratorAuthorizer: AdministratorAuthorizer = {
  async requireAdministrator(cookie) {
    if (!cookie.split(';').some((value) => value.trim() === administratorCookie))
      throw new RequestError(401, 'login-required');
    return administrator;
  },
};
