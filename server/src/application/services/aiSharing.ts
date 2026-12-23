import type { AccessService } from '../ports/access';
import type { AiIdentity } from '../ports/ai';
import type { AiSharingApplication } from '../ports/aiSharing';
import { RequestError } from '../../domain/requestError';
import { isSharedRole } from '../../../../shared/access';

export class AiSharing implements AiSharingApplication {
  constructor(
    private readonly access: Pick<
      AccessService,
      'account' | 'require' | 'sharing' | 'share' | 'invalidate'
    >,
    private readonly changed: () => Promise<void>,
    private readonly fingerprint: (parts: unknown[]) => string,
  ) {}

  async get(identity: AiIdentity, id: string) {
    if (!this.access.sharing)
      throw new RequestError(503, 'document_tools_unavailable');
    this.access.invalidate?.();
    await this.access.require(id, identity.session, 'owner');
    return this.access.sharing(id, identity.session);
  }

  async execute(
    identity: AiIdentity,
    id: string,
    body: Record<string, unknown>,
    action: string,
    revision?: string,
  ) {
    if (
      identity.approvedAction !== action ||
      !/^[A-Za-z0-9_-]{20,200}$/.test(action)
    )
      throw new RequestError(403, 'action_approval_required');
    if (!revision || !/^[A-Za-z0-9_-]{1,200}$/.test(revision))
      throw new RequestError(409, 'document_changed');
    if (
      Object.keys(body).some((key) => !['email', 'role'].includes(key)) ||
      typeof body.email !== 'string' ||
      body.email.length > 254 ||
      (body.role !== null && !isSharedRole(body.role))
    )
      throw new RequestError(400, 'invalid_ai_action');
    const email = body.email.trim().toLowerCase();
    const fingerprint = this.fingerprint([
      'share',
      id,
      revision,
      email,
      body.role,
    ]);
    this.access.invalidate?.();
    const actor = await this.access.account(identity.session);
    if (actor?.id !== identity.account.id)
      throw new RequestError(401, 'authentication_required');
    await this.access.share(
      id,
      identity.session,
      { email, role: body.role },
      {
        expectedRevision: revision,
        receipt: {
          id: action,
          actor: actor.id,
          fingerprint,
          expiresAt: Date.now() + 86400_000,
          result: { id, applied: true },
        },
      },
    );
    await this.changed();
    return { id, applied: true };
  }
}
