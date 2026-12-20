import { createContext, useContext } from 'react';
import type { Account } from '../../../../shared/access';
import { httpClient } from '../http/httpClient';

export type Session = { enabled: boolean; account: Account | null };
export class AccessError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export async function accessRequest<T>(path: string, body?: object): Promise<T> {
  const response = await httpClient(`/api/${path}`, body === undefined ? {} : { method: 'POST', json: body });
  const data = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new AccessError(response.status, data.error ?? 'request-failed');
  return data;
}
export const AccessContext = createContext<{ session: Session; setSession: (session: Session) => void } | null>(null);
export const useAccessSession = () => useContext(AccessContext)!;
