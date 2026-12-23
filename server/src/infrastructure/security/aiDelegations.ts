import { randomBytes } from 'node:crypto';
import type { AccountReader } from '../../application/ports/access';
import type {
  AiDelegationBroker,
  AiIdentity,
} from '../../application/ports/ai';
import { RequestError } from '../../domain/requestError';

interface Delegation extends AiIdentity {
  expires: number;
}

/** Request-scoped credentials let Python call back without receiving the user's cookie. */
export class AiDelegations implements AiDelegationBroker {
  private readonly active = new Map<string, Delegation>();
  private readonly requests = new Map<string, number[]>();

  constructor(
    private readonly access: AccountReader,
    private readonly now = Date.now,
  ) {}

  async issue(session: string, approvedAction?: string): Promise<string> {
    const account = await this.access.account(session);
    if (!account) throw new RequestError(401, 'authentication_required');
    const now = this.now();
    for (const [key, value] of this.active)
      if (value.expires <= now) this.active.delete(key);
    for (const [key, times] of this.requests) {
      if (!times.some((time) => time > now - 60_000)) this.requests.delete(key);
    }
    const recent = (this.requests.get(account.id) ?? []).filter(
      (time) => time > now - 60_000,
    );
    if (
      this.active.size >= 256 ||
      recent.length >= 30 ||
      [...this.active.values()].filter(
        (value) => value.account.id === account.id,
      ).length >= 2
    )
      throw new RequestError(429, 'agent_rate_limited');
    this.requests.set(account.id, [...recent, now]);
    const token = randomBytes(32).toString('base64url');
    this.active.set(token, {
      account,
      session,
      approvedAction,
      expires: now + 180_000,
    });
    return token;
  }

  async resolve(token: string): Promise<AiIdentity> {
    const grant = this.active.get(token);
    if (!grant || grant.expires <= this.now())
      throw new RequestError(401, 'authentication_required');
    const account = await this.access.account(grant.session);
    if (
      !account ||
      account.id !== grant.account.id ||
      this.active.get(token) !== grant ||
      grant.expires <= this.now()
    )
      throw new RequestError(401, 'authentication_required');
    return {
      account,
      session: grant.session,
      approvedAction: grant.approvedAction,
    };
  }

  revoke(token: string): void {
    this.active.delete(token);
  }
}
