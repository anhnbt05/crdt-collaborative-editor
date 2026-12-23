import type { AiIdentity } from './ai';
import type { AiSharingSnapshot } from '../../domain/aiSharing';

export interface AiSharingApplication {
  get(identity: AiIdentity, id: string): Promise<AiSharingSnapshot>;
  execute(
    identity: AiIdentity,
    id: string,
    body: Record<string, unknown>,
    action: string,
    revision?: string,
  ): Promise<{ id: string; applied: boolean }>;
}
