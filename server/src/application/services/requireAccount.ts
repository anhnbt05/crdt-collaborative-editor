import type { AccountReader } from '../ports/access';
import { RequestError } from '../../domain/requestError';

/** Resolve the current account through its session adapter before running a private operation. */
export async function requireAccount(accounts: AccountReader, token: string) {
  const account = await accounts.account(token);
  if (!account) throw new RequestError(401, 'login-required');
  return account;
}

export async function requireWorkspaceAccount(accounts: AccountReader, token: string) {
  const account = await requireAccount(accounts, token);
  if (account.systemRole === 'admin') throw new RequestError(403, 'access-denied');
  return account;
}
