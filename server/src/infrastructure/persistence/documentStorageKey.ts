import { createHash } from 'node:crypto';

/** Stable on-disk identity shared by state, history, contracts, attachments and tombstones. */
export const documentStorageKey = (docId: string): string => createHash('sha256').update(docId).digest('hex');
