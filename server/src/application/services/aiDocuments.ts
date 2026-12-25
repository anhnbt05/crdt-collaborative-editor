import type { AccessService } from '../ports/access';
import type { WorkspaceService } from '../ports/workspace';
import type { AiIdentity } from '../ports/ai';
import type {
  AiCreationKeys,
  AiDocumentContent,
  AiDocumentsApplication,
  AiDocumentSearch,
} from '../ports/aiDocuments';
import { RequestError } from '../../domain/requestError';
import type { MutationReceipt } from '../../domain/mutationReceipt';
import {
  aiMutationFingerprintParts,
  type AiDocumentMutation,
} from '../../domain/aiDocumentMutation';

export class AiDocuments implements AiDocumentsApplication {
  constructor(
    private readonly access: Pick<
      AccessService,
      'account' | 'require' | 'create' | 'invalidate'
    >,
    private readonly workspace: Pick<WorkspaceService, 'documents'>,
    private readonly content: AiDocumentContent,
    private readonly creationKeys: AiCreationKeys,
    private readonly accessRevision: () => number,
    private readonly fingerprint: (parts: unknown[]) => string,
    private readonly index?: AiDocumentSearch,
  ) {}

  async get(identity: AiIdentity, id: string) {
    await this.access.require(id, identity.session, 'read');
    const snapshot = await this.content.read(id);
    const role = await this.access.require(id, identity.session, 'read');
    return { ...snapshot, role };
  }

  async list(identity: AiIdentity) {
    const page = await this.workspace.documents(identity.session, {
      section: 'all',
      search: '',
      sort: 'recent',
      limit: 20,
    });
    const documents = [];
    for (const item of page.items) {
      const { text: _text, ...summary } = await this.get(identity, item.id);
      documents.push(summary);
    }
    return { documents, has_more: !!page.nextCursor };
  }

  async search(identity: AiIdentity, query: string) {
    if (!this.index) throw new RequestError(503, 'document_search_unavailable');
    return this.index.search(identity.account.id, query);
  }

  async execute(
    identity: AiIdentity,
    mutation: AiDocumentMutation,
    action: string,
  ) {
    if (
      !/^[A-Za-z0-9_-]{20,200}$/.test(action) ||
      identity.approvedAction !== action
    )
      throw new RequestError(403, 'action_approval_required');
    const fingerprint = this.fingerprint(aiMutationFingerprintParts(mutation));
    const receipt: MutationReceipt = {
      id: action,
      actor: identity.account.id,
      fingerprint,
      expiresAt: Date.now() + 86400_000,
      result: {},
    };
    if (mutation.kind === 'create') {
      const documentId = await this.creationKeys.reserve(
        identity.account.id,
        action,
        fingerprint,
      );
      await this.access.create(identity.session, mutation.title, documentId);
      return this.content.write(
        documentId,
        { title: mutation.title, append_text: mutation.text },
        receipt,
        undefined,
        this.guard(identity, documentId, 'edit'),
      );
    }
    if (mutation.kind === 'delete') {
      return this.content.remove(
        mutation.id,
        receipt,
        mutation.revision,
        this.guard(identity, mutation.id, 'owner'),
      );
    }
    return this.content.write(
      mutation.id,
      mutation.change,
      receipt,
      mutation.revision,
      this.guard(identity, mutation.id, 'edit'),
    );
  }

  private guard(
    identity: AiIdentity,
    id: string,
    permission: 'edit' | 'owner',
  ) {
    return async () => {
      const revision = this.accessRevision();
      this.access.invalidate?.();
      const actor = await this.access.account(identity.session);
      if (actor?.id !== identity.account.id)
        throw new RequestError(401, 'authentication_required');
      await this.access.require(id, identity.session, permission);
      const current = () => {
        if (revision !== this.accessRevision())
          throw new RequestError(409, 'document_access_changed');
      };
      current();
      return current;
    };
  }
}
