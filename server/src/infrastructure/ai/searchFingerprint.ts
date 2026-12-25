import { createHash } from 'node:crypto';
import type { SearchFingerprint } from '../../application/ports/documentSearch';

/** Formatting and Yjs clock changes do not require generating new embeddings. */
export const searchFingerprint: SearchFingerprint = document =>
  createHash('sha256').update(JSON.stringify([document.title, document.text])).digest('hex');
