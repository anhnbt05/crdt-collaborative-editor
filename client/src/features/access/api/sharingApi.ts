import type { DocumentAccess, SharedRole } from '../../../../../shared/access';
import { accessRequest } from '../../../shared/access/session';
import { docPath } from '../model/presentation';

export interface SharingChange {
  email?: string;
  role?: SharedRole | null;
  linkRole?: SharedRole | null;
  notify?: boolean;
}
export const updateSharing = (doc: string, body: SharingChange, signal: AbortSignal) =>
  accessRequest<DocumentAccess>(docPath(doc, 'access'), body, signal);
