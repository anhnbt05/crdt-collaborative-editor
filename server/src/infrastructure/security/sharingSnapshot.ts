import { createHash } from 'node:crypto';
import type { DocumentAccess } from '../../../../shared/access';
import type { AiSharingSnapshot } from '../../domain/aiSharing';
import { RequestError } from '../../domain/requestError';

export function sharingSnapshot(
  id: string,
  info: DocumentAccess,
): AiSharingSnapshot {
  if (info.role !== 'owner') throw new RequestError(403, 'access-denied');
  const entries = [
    ...(info.collaborators ?? []).map((member) => ({
      email: member.account.email,
      role: member.role,
      expires: null,
    })),
    ...(info.invitations ?? []).map((invite) => ({
      email: invite.email,
      role: invite.role,
      expires: invite.expires,
    })),
  ].sort((left, right) => left.email.localeCompare(right.email));
  const linkRole = info.linkRole ?? null;
  return {
    id,
    revision: createHash('sha256')
      .update(JSON.stringify([id, linkRole, entries]))
      .digest('hex'),
    members: entries.map(({ email, role }) => ({ email, role })),
    link_role: linkRole,
  };
}
