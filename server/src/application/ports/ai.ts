import type { Account } from '../../../../shared/access';

export interface AiIdentity {
  account: Account;
  session: string;
  approvedAction?: string;
}

export interface AiDelegationBroker {
  issue(session: string, approvedAction?: string): Promise<string>;
  resolve(token: string): Promise<AiIdentity>;
  revoke(token: string): void;
}
