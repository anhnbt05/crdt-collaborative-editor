import type { Role } from '../../../../shared/access';
import type { AiIdentity } from './ai';
import type { MutationReceipt } from '../../domain/mutationReceipt';
import type {
  AiDocumentChange,
  AiDocumentMutation,
} from '../../domain/aiDocumentMutation';

export interface AiDocumentSnapshot {
  id: string;
  title: string;
  text: string;
  revision: string;
}
export type AiDocumentView = AiDocumentSnapshot & { role: Role };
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

export interface AiSearchCandidates {
  document_ids: string[];
  has_more: boolean;
  /** Some accessible documents could not be indexed in time to be searched. */
  incomplete: boolean;
}

export interface AiDocumentSearch {
  search(userId: string, query: string): Promise<AiSearchCandidates>;
}

export interface AiCreationKeys {
  reserve(actor: string, action: string, fingerprint: string): Promise<string>;
}

export interface AiDocumentsApplication {
  list(identity: AiIdentity): Promise<{
    documents: Array<Omit<AiDocumentView, 'text'>>;
    has_more: boolean;
  }>;
  search(identity: AiIdentity, query: string): Promise<AiSearchCandidates>;
  get(identity: AiIdentity, id: string): Promise<AiDocumentView>;
  execute(
    identity: AiIdentity,
    mutation: AiDocumentMutation,
    action: string,
  ): Promise<Record<string, unknown>>;
}
