import type { AdminDocument } from '../../../shared/documentAdmin';
import type { MutationReceipt } from './mutationReceipt';

export type CatalogDocument = Omit<
  AdminDocument,
  'connectedUsers' | 'owner'
> & { deletionReceipt?: MutationReceipt };
export const isStorageKey = (value: string): boolean =>
  /^[a-f0-9]{64}$/.test(value);
