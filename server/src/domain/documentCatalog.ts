import type { AdminDocument } from '../../../shared/documentAdmin';

export type CatalogDocument = Omit<AdminDocument, 'connectedUsers' | 'owner'>;
export const isStorageKey = (value: string): boolean => /^[a-f0-9]{64}$/.test(value);
