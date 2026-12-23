import type { AccessService } from '../ports/access';
import type { WorkspaceService } from '../ports/workspace';
import type { AiIdentity } from '../ports/ai';
import type {
  AiCreationKeys,
  AiDocumentChange,
  AiDocumentContent,
  AiDocumentsApplication,
} from '../ports/aiDocuments';
import { RequestError } from '../../domain/requestError';
import type { MutationReceipt } from '../../domain/mutationReceipt';

function optionalText(
  body: Record<string, unknown>,
  key: string,
  max: number,
  allowEmpty = false,
): string | undefined {
  const value = body[key];
  if (value === undefined) return;
  if (
    typeof value !== 'string' ||
    value.length > max ||
    (!allowEmpty && !value.trim())
  )
    throw new RequestError(400, 'invalid_ai_action');
  return value;
}

export class AiDocuments implements AiDocumentsApplication {
  constructor(
    private readonly access: AccessService,
    private readonly workspace: WorkspaceService,
    private readonly content: AiDocumentContent,
    private readonly creationKeys: AiCreationKeys,
    private readonly accessRevision: () => number,
    private readonly fingerprint: (parts: unknown[]) => string,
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

  async execute(
    identity: AiIdentity,
    kind: 'create' | 'update' | 'delete',
    id: string | undefined,
    body: Record<string, unknown>,
    action: string,
    revision?: string,
  ) {
    if (
      !/^[A-Za-z0-9_-]{20,200}$/.test(action) ||
      identity.approvedAction !== action
    )
      throw new RequestError(403, 'action_approval_required');
    const allowed =
      kind === 'create'
        ? ['title', 'text']
        : kind === 'delete'
          ? []
          : ['title', 'find_text', 'replacement', 'append_text'];
    if (Object.keys(body).some((key) => !allowed.includes(key)))
      throw new RequestError(400, 'invalid_ai_action');
    const title = optionalText(body, 'title', 80);
    const find = optionalText(body, 'find_text', 16000);
    const replacement = optionalText(body, 'replacement', 16000, true);
    const append = optionalText(
      body,
      kind === 'create' ? 'text' : 'append_text',
      16000,
      true,
    );
    if (
      (kind === 'create' && !title) ||
      (kind === 'update' &&
        !title &&
        find === undefined &&
        append === undefined) ||
      (find === undefined) !== (replacement === undefined) ||
      (find !== undefined && append !== undefined)
    )
      throw new RequestError(400, 'invalid_ai_action');
    if (
      kind !== 'create' &&
      (!id || !revision || !/^[A-Za-z0-9_-]{1,200}$/.test(revision))
    )
      throw new RequestError(409, 'document_changed');
    const fingerprint = this.fingerprint([
      kind,
      id ?? null,
      revision ?? null,
      title,
      find,
      replacement,
      append,
    ]);
    const receipt: MutationReceipt = {
      id: action,
      actor: identity.account.id,
      fingerprint,
      expiresAt: Date.now() + 86400_000,
      result: {},
    };
    const change: AiDocumentChange = {
      title,
      find_text: find,
      replacement,
      append_text: append,
    };
    if (kind === 'create') {
      const documentId = await this.creationKeys.reserve(
        identity.account.id,
        action,
        fingerprint,
      );
      await this.access.create(identity.session, title, documentId);
      return this.content.write(
        documentId,
        change,
        receipt,
        undefined,
        this.guard(identity, documentId, 'edit'),
      );
    }
    const guard = this.guard(
      identity,
      id!,
      kind === 'delete' ? 'owner' : 'edit',
    );
    if (kind === 'delete')
      return this.content.remove(id!, receipt, revision!, guard);
    return this.content.write(id!, change, receipt, revision!, guard);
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
