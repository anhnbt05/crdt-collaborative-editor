import { createContext, useContext } from 'react';
import type { Account, AuthFeatures } from '../../../../shared/access';
import type { PersonalWorkspace } from '../../../../shared/workspace';
import { httpClient } from '../http/httpClient';

export type Session = {
  enabled: boolean;
  account: Account | null;
  workspace?: PersonalWorkspace;
  features?: AuthFeatures;
};
export class AccessError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export async function accessRequest<T>(path: string, body?: object, signal?: AbortSignal): Promise<T> {
  const response = await httpClient(
    `/api/${path}`,
    body === undefined ? { signal } : { method: 'POST', json: body, signal },
  );
  const data = (await response.json()) as T & { error?: string; code?: string };
  if (!response.ok)
    throw new AccessError(
      response.status,
      data.code ??
        data.error ??
        (response.status === 429 ? 'authentication-rate-exceeded' : 'request-failed'),
    );
  return data;
}
export const AccessContext = createContext<{
  session: Session;
  setSession: (session: Session) => void;
} | null>(null);
export const useAccessSession = () => useContext(AccessContext)!;
