export interface MutationReceipt {
  id: string;
  actor: string;
  fingerprint: string;
  expiresAt: number;
  result: Record<string, unknown>;
}

export function readMutationReceipt(value: unknown): MutationReceipt {
  if (!value || typeof value !== 'object')
    throw new Error('Invalid mutation receipt');
  const item = value as MutationReceipt;
  if (
    typeof item.id !== 'string' ||
    !/^[A-Za-z0-9_-]{20,200}$/.test(item.id) ||
    typeof item.actor !== 'string' ||
    !item.actor ||
    item.actor.length > 200 ||
    typeof item.fingerprint !== 'string' ||
    !/^[a-f0-9]{64}$/.test(item.fingerprint) ||
    !Number.isSafeInteger(item.expiresAt) ||
    item.expiresAt < 0 ||
    !item.result ||
    typeof item.result !== 'object' ||
    Array.isArray(item.result)
  )
    throw new Error('Invalid mutation receipt');
  return item;
}
