import type { SharedRole } from '../../../shared/access';
import type { MutationReceipt } from './mutationReceipt';

export interface AiSharingSnapshot {
  id: string;
  revision: string;
  members: Array<{ email: string; role: SharedRole }>;
  link_role: SharedRole | null;
}

export interface SharingApproval {
  receipt: MutationReceipt;
  expectedRevision: string;
}
