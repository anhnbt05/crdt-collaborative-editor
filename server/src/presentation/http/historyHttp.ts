import type { AccessService } from '../../application/ports/access';
import type { onRequestPayload } from '@hocuspocus/server';
import type * as Y from 'yjs';
import {
  CompatibilityError,
  readContract,
  type CollaborationContract,
} from '../../../../shared/compatibility';
import { DocumentDeletedError } from '../../../../shared/documentAdmin';
import type { DocumentAvailability } from '../../application/ports/documentCatalog';
import type { ServerMetrics } from '../../application/ports/serverMetrics';
import {
  RestoreConflict,
  RestoreWriteError,
  type VersionHistoryService,
} from '../../application/services/versionHistory';
import { HistoryComparisonError, HistoryMetadataError } from '../../domain/historyErrors';
import { readJsonBody, RequestError, requireDocumentName } from '../security/requestSecurity';
import { historyComparisonStatus, historyMetadataStatus } from './historyErrorStatus';
import { replyJson, requireHttpMethod } from './httpResponse';

interface HistoryHttpDependencies {
  access?: AccessService;
  versions: VersionHistoryService<Y.Doc>;
  catalog: DocumentAvailability;
  metrics: ServerMetrics;
  validateContract: (contract: CollaborationContract | null, name: string) => void;
}

const routes: Record<string, string> = {
  '/api/history': 'GET',
  '/api/history/preview': 'GET',
  '/api/history/compare': 'GET',
  '/api/history/revision': 'GET',
  '/api/history/metadata': 'POST',
  '/api/history/restore': 'POST',
};

export function createHistoryHttpHandler({
  versions,
  catalog,
  metrics,
  validateContract,
  access,
}: HistoryHttpDependencies) {
  function requireActiveDocument(name: string) {
    requireDocumentName(name);
    catalog.requireActive(name);
  }

  async function readHistory({ request, response, instance }: onRequestPayload, url: URL) {
    const historyDoc = url.searchParams.get('doc') ?? 'default-doc';
    await access?.require(historyDoc, access.token(request.headers.cookie));
    requireActiveDocument(historyDoc);
    if (url.pathname === '/api/history') {
      replyJson(response, await versions.list(historyDoc, instance.documents.get(historyDoc)));
    }
    if (url.pathname === '/api/history/preview') {
      const id = url.searchParams.get('id') || '';
      replyJson(
        response,
        await versions.preview(historyDoc, id, instance.documents.get(historyDoc)),
      );
    }

    let result: unknown;
    try {
      const getDocument = () => {
        const document = instance.documents.get(historyDoc);
        // Hocuspocus registers documents before their persisted state has loaded.
        return document?.isLoading ? undefined : document;
      };
      result = url.pathname.endsWith('/revision')
        ? await versions.revision(historyDoc, getDocument)
        : await versions.compare(
            historyDoc,
            url.searchParams.get('from') || '',
            url.searchParams.get('to') || '',
            getDocument,
          );
    } catch (error) {
      if (error instanceof HistoryComparisonError)
        replyJson(response, { error: error.reason }, historyComparisonStatus[error.reason]);
      if (error instanceof CompatibilityError) replyJson(response, { error: error.reason }, 409);
      replyJson(response, { error: 'comparison-unavailable' }, 503);
    }
    replyJson(response, result);
  }

  async function updateMetadata({ request, response }: onRequestPayload) {
    let result: Awaited<ReturnType<VersionHistoryService<Y.Doc>['updateMetadata']>>;
    try {
      const body = await readJsonBody(request);
      if (
        typeof body.docName !== 'string' ||
        !body.docName ||
        typeof body.id !== 'string' ||
        !body.id
      ) {
        throw new HistoryMetadataError('invalid-metadata');
      }
      await access?.require(body.docName, access.token(request.headers.cookie), 'edit');
      requireActiveDocument(body.docName);
      result = await versions.updateMetadata(body.docName, body.id, body);
    } catch (error) {
      if (error instanceof RequestError) throw error;
      if (error instanceof DocumentDeletedError) throw error;
      if (error instanceof HistoryMetadataError)
        replyJson(
          response,
          { applied: false, error: error.reason },
          historyMetadataStatus[error.reason],
        );
      replyJson(response, { applied: false, error: 'metadata-save-failed' }, 503);
    }
    replyJson(response, { applied: true, ...result });
  }

  async function restore({ request, response, instance }: onRequestPayload) {
    const body = await readJsonBody(request);
    const docName = typeof body.docName === 'string' ? body.docName : '';
    await access?.require(docName, access.token(request.headers.cookie), 'edit');
    requireActiveDocument(docName);
    const id = typeof body.id === 'string' ? body.id : '';
    const userId = access
      ? ((await access.account(access.token(request.headers.cookie)))?.id ?? '')
      : typeof body.userId === 'string' && body.userId.length <= 100
        ? body.userId
        : '';
    let bytes: number | undefined;
    try {
      const contract = readContract(body.contract);
      validateContract(contract, docName);
      if (typeof body.precondition !== 'string' || !body.precondition)
        throw new RestoreConflict('missing-or-invalid-precondition');
      const direct = await instance.openDirectConnection(docName);
      let failed = false;
      try {
        await access?.require(docName, access.token(request.headers.cookie), 'edit');
        bytes = await versions.restore(
          docName,
          id,
          direct.document!,
          userId,
          contract,
          body.precondition,
        );
      } catch (error) {
        failed = true;
        throw error;
      } finally {
        try {
          await direct.disconnect();
        } catch {
          if (!failed) throw new RestoreWriteError(bytes !== undefined);
        }
      }
    } catch (error) {
      if (error instanceof RequestError) throw error;
      if (error instanceof DocumentDeletedError) throw error;
      if (error instanceof RestoreConflict)
        replyJson(response, { ok: false, applied: false, error: error.reason }, 409);
      if (error instanceof RestoreWriteError)
        replyJson(response, { ok: false, applied: error.applied, error: error.message }, 503);
      if (error instanceof CompatibilityError)
        replyJson(response, { ok: false, error: error.reason }, 409);
      replyJson(
        response,
        {
          ok: false,
          applied: bytes !== undefined,
          error:
            bytes !== undefined ? 'restore-applied-history-unavailable' : 'restore-save-failed',
        },
        503,
      );
    }
    if (bytes !== undefined) metrics.persistenceBytesWritten += bytes;
    replyJson(response, { ok: true, applied: bytes !== undefined });
  }

  return async (data: onRequestPayload, url: URL) => {
    const method = routes[url.pathname];
    if (!method) return;
    requireHttpMethod(data.request, data.response, method);
    if (url.pathname === '/api/history/metadata') return updateMetadata(data);
    if (url.pathname === '/api/history/restore') return restore(data);
    return readHistory(data, url);
  };
}
