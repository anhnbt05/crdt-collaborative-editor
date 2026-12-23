import type { Role } from '../../../../shared/access';
import type { AiIdentity } from './ai';
import type { MutationReceipt } from '../../domain/mutationReceipt';

export interface AiDocumentSnapshot {
  id: string;
  title: string;
  text: string;
  revision: string;
}
export type AiDocumentView = AiDocumentSnapshot & { role: Role };
export interface AiDocumentChange {
  title?: string;
  find_text?: string;
  replacement?: string;
  append_text?: string;
}
export type MutationGuard = () => Promise<() => void>;

export interface AiDocumentContent {
  read(id: string): Promise<AiDocumentSnapshot>;
  write(
    id: string,
    change: AiDocumentChange,
    receipt: MutationReceipt,
    revision: string | undefined,
    guard: MutationGuard,
  ): Promise<Record<string, unknown>>;
  remove(
    id: string,
    receipt: MutationReceipt,
    revision: string,
    guard: MutationGuard,
  ): Promise<Record<string, unknown>>;
}

export interface AiCreationKeys {
  reserve(actor: string, action: string, fingerprint: string): Promise<string>;
}

export interface AiDocumentsApplication {
  list(
    identity: AiIdentity,
  ): Promise<{
    documents: Array<Omit<AiDocumentView, 'text'>>;
    has_more: boolean;
  }>;
  get(identity: AiIdentity, id: string): Promise<AiDocumentView>;
  execute(
    identity: AiIdentity,
    kind: 'create' | 'update' | 'delete',
    id: string | undefined,
    body: Record<string, unknown>,
    action: string,
    revision?: string,
  ): Promise<Record<string, unknown>>;
}
