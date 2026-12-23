import * as Y from 'yjs';
import { setImmediate as settleMessages } from 'node:timers/promises';
import type { Hocuspocus } from '@hocuspocus/server';
import type {
  AiDocumentContent,
  MutationGuard,
} from '../../application/ports/aiDocuments';
import type { AiDocumentChange } from '../../domain/aiDocumentMutation';
import type { MutationReceipt } from '../../domain/mutationReceipt';
import type { VersionHistoryService } from '../../application/services/versionHistory';
import type { DocumentAdminService } from '../../application/services/documentAdmin';
import type { WorkspaceService } from '../../application/ports/workspace';
import type { DocumentCatalog } from '../persistence/documentCatalog';
import type { FileDocumentPersistence } from '../persistence/fileDocumentPersistence';
import { documentStorageKey } from '../persistence/documentStorageKey';
import { RequestError } from '../../domain/requestError';
import { captureAiDocument, changeAiDocument } from './documentText';

interface Dependencies {
  server: Pick<Hocuspocus, 'openDirectConnection'>;
  versions: VersionHistoryService<Y.Doc>;
  persistence: FileDocumentPersistence;
  catalog: DocumentCatalog;
  admin: DocumentAdminService;
  workspace?: WorkspaceService;
  validate: (id: string) => void;
}

function replay(receipts: MutationReceipt[], request: MutationReceipt) {
  const existing = receipts.find(
    (item) => item.id === request.id && item.expiresAt > Date.now(),
  );
  if (!existing) return;
  if (
    existing.actor !== request.actor ||
    existing.fingerprint !== request.fingerprint
  )
    throw new RequestError(409, 'action_payload_changed');
  return existing.result;
}

/** Coordinate live Yjs updates with restore/store queues and protected on-disk receipts. */
export class LiveAiDocuments implements AiDocumentContent {
  private readonly fences = new Map<string, Promise<void>>();
  constructor(private readonly dependencies: Dependencies) {}

  async ready(id: string) {
    while (this.fences.has(id)) await this.fences.get(id);
  }

  private fence(id: string) {
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.fences.set(id, pending);
    return () => {
      if (this.fences.get(id) === pending) this.fences.delete(id);
      release();
    };
  }

  async read(id: string) {
    const { server, versions, validate } = this.dependencies;
    await this.ready(id);
    validate(id);
    const connection = await server.openDirectConnection(id);
    try {
      const generation = await versions.generation(id);
      validate(id);
      return captureAiDocument(id, connection.document!, generation);
    } finally {
      await connection.disconnect();
    }
  }

  async write(
    id: string,
    change: AiDocumentChange,
    receipt: MutationReceipt,
    revision: string | undefined,
    guard: MutationGuard,
  ) {
    const { server, versions, persistence, catalog, workspace, validate } =
      this.dependencies;
    validate(id);
    const connection = await server.openDirectConnection(id);
    try {
      return await versions.withExclusiveDocument(id, async () => {
        const document = connection.document!;
        const stored = await persistence.loadRecord(id);
        const generation = await versions.generation(id);
        const authorize = await guard();
        const repeated = replay(stored?.receipts ?? [], receipt);
        if (repeated) {
          validate(id);
          await catalog.register(
            id,
            document,
            Y.encodeStateAsUpdate(document).byteLength,
          );
          await workspace?.syncDocument(
            id,
            captureAiDocument(id, document, generation).title,
          );
          return repeated;
        }
        if (
          (stored?.receipts ?? []).filter((item) => item.expiresAt > Date.now())
            .length >= 256
        )
          throw new RequestError(429, 'agent_rate_limited');
        const planned = new Y.Doc();
        const release = this.fence(id);
        let result: Record<string, unknown>;
        try {
          // Hooks already past the fence must finish applying before this capture.
          await settleMessages();
          authorize();
          validate(id);
          versions.requireGeneration(id, generation);
          const current = captureAiDocument(id, document, generation);
          if (revision ? current.revision !== revision : current.text !== '')
            throw new RequestError(409, 'document_changed');
          Y.applyUpdate(planned, Y.encodeStateAsUpdate(document));
          planned.transact(() => changeAiDocument(planned, change));
          const next = captureAiDocument(id, planned, generation);
          result = { id, revision: next.revision };
          authorize();
          validate(id);
          versions.requireGeneration(id, generation);
          await persistence.storeWithReceipt(
            id,
            Y.encodeStateAsUpdate(planned),
            generation,
            { ...receipt, result },
          );
          Y.applyUpdate(
            document,
            Y.encodeStateAsUpdate(planned),
            receipt.actor,
          );
          versions.observe(id, document, receipt.actor);
        } finally {
          planned.destroy();
          release();
        }
        await catalog.register(
          id,
          document,
          Y.encodeStateAsUpdate(document).byteLength,
        );
        await workspace?.syncDocument(
          id,
          captureAiDocument(id, document, generation).title,
        );
        return result;
      });
    } finally {
      await connection.disconnect();
    }
  }

  async remove(
    id: string,
    receipt: MutationReceipt,
    revision: string,
    guard: MutationGuard,
  ) {
    const { server, versions, catalog, admin, workspace, validate } =
      this.dependencies;
    const entry = (await catalog.list()).find(
      (item) => item.storageKey === documentStorageKey(id),
    );
    const repeated = replay(
      entry?.deletionReceipt ? [entry.deletionReceipt] : [],
      receipt,
    );
    if (repeated) {
      await workspace?.deleted(id);
      return repeated;
    }
    const authorize = await guard();
    authorize();
    await this.ready(id);
    validate(id);
    const connection = await server.openDirectConnection(id);
    let release: (() => void) | undefined;
    try {
      const generation = await versions.generation(id);
      const verify = () => {
        authorize();
        validate(id);
        versions.requireGeneration(id, generation);
        if (
          versions.isRestoring(id) ||
          captureAiDocument(id, connection.document!, generation).revision !==
            revision
        )
          throw new RequestError(409, 'document_changed');
      };
      verify();
      release = this.fence(id);
      await settleMessages();
      verify();
      const result = { deleted: true };
      await admin.delete(
        documentStorageKey(id),
        id,
        { ...receipt, result },
        verify,
      );
      await workspace?.deleted(id);
      return result;
    } finally {
      release?.();
      await connection.disconnect();
    }
  }
}
