import { describe, expect, it } from 'vitest';
import { AiDelegations } from '../../server/src/infrastructure/security/aiDelegations';
import type { Account } from '../../shared/access';

const alice: Account = {
  id: 'alice',
  name: 'Alice',
  email: 'alice@example.test',
};

describe('request-scoped AI delegation', () => {
  it('keeps the original cookie server-side and gives chat no write capability', async () => {
    const broker = new AiDelegations({ account: () => alice });
    const token = await broker.issue('private-session-cookie');
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(token).not.toContain('private-session-cookie');
    expect(await broker.resolve(token)).toEqual({
      account: alice,
      session: 'private-session-cookie',
      approvedAction: undefined,
    });
    broker.revoke(token);
    await expect(broker.resolve(token)).rejects.toThrow(
      'authentication_required',
    );
  });

  it('binds a confirmation to one action and rechecks the account on callback', async () => {
    let active: Account | null = alice;
    const broker = new AiDelegations({ account: () => active });
    const token = await broker.issue('session', 'approved-action');
    expect((await broker.resolve(token)).approvedAction).toBe(
      'approved-action',
    );
    active = null;
    await expect(broker.resolve(token)).rejects.toThrow(
      'authentication_required',
    );
  });

  it('rejects forged/expired tokens and expired sessions', async () => {
    let now = 0;
    const broker = new AiDelegations({ account: () => alice }, () => now);
    await expect(broker.resolve('forged')).rejects.toThrow(
      'authentication_required',
    );
    const token = await broker.issue('session');
    now = 180_000;
    await expect(broker.resolve(token)).rejects.toThrow(
      'authentication_required',
    );
    await expect(
      new AiDelegations({ account: () => null }).issue('invalid'),
    ).rejects.toThrow('authentication_required');
  });

  it('does not accept a callback whose session now identifies another user', async () => {
    let actor = alice;
    const broker = new AiDelegations({ account: () => actor });
    const token = await broker.issue('session');
    actor = { ...alice, id: 'bob' };
    await expect(broker.resolve(token)).rejects.toThrow(
      'authentication_required',
    );
  });

  it('bounds per-account concurrency and request frequency', async () => {
    let now = 0;
    const broker = new AiDelegations({ account: () => alice }, () => now);
    const first = await broker.issue('session');
    const second = await broker.issue('session');
    await expect(broker.issue('session')).rejects.toThrow('agent_rate_limited');
    broker.revoke(first);
    broker.revoke(second);
    for (let index = 2; index < 30; index++)
      broker.revoke(await broker.issue('session'));
    await expect(broker.issue('session')).rejects.toThrow('agent_rate_limited');
    now = 60_001;
    const next = await broker.issue('session');
    expect((await broker.resolve(next)).account.id).toBe('alice');
  });
});
