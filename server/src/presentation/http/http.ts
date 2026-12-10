import type { onRequestPayload } from '@hocuspocus/server';
import type * as Y from 'yjs';
import { historyComparisonStatus, historyMetadataStatus } from './historyErrorStatus';
import type { ServerMetrics } from '../../application/ports/serverMetrics';
import { HistoryMetadataError } from '../../domain/historyErrors';
import { RestoreConflict, RestoreWriteError, VersionHistoryService } from '../../application/services/versionHistory';
import {
  CompatibilityError,
  RestoreGenerationError,
  readContract,
  type CollaborationContract,
} from '../../../../shared/compatibility';
import type { ImageStore } from '../../application/ports/imageStore';
import { createImageHttpHandler } from './imageHttp';
import { replyJson, requireHttpMethod } from './httpResponse';
import { HistoryComparisonError } from '../../domain/historyErrors';
import { readJsonBody, RequestError, RequestSecurity, requireDocumentName } from '../security/requestSecurity';
import { DocumentDeletedError } from '../../../../shared/documentAdmin';
import type { DocumentAvailability } from '../../application/ports/documentCatalog';
import type { DocumentAdminService } from '../../application/services/documentAdmin';
import type { AdminAccess } from './adminAccess';
import { createAdminHttpHandler } from './adminHttp';

interface HttpDependencies {
  versions: VersionHistoryService<Y.Doc>;
  security: RequestSecurity;
  metrics: ServerMetrics;
  images: ImageStore;
  catalog: DocumentAvailability;
  admin: DocumentAdminService;
  adminAccess: AdminAccess;
  validateContract: (contract: CollaborationContract | null, name: string) => void;
}

/** All HTTP routes share validation and safe error handling before touching document services. */
export function createHttpHandler({
  versions,
  security,
  metrics,
  validateContract,
  images,
  catalog,
  admin,
  adminAccess,
}: HttpDependencies) {
  const handleImages = createImageHttpHandler({ images, versions, validateContract });
  const handleAdmin = createAdminHttpHandler(adminAccess, admin);
  return async (data: onRequestPayload) => {
    const { request, response, instance } = data;
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('X-Robots-Tag', 'noindex, nofollow');
    try {
      security.checkRequest(request);
      const url = new URL(request.url ?? '/', 'http://localhost');
      await catalog.ready();

      if (url.pathname === '/healthz' && request.method === 'GET') replyJson(response, { status: 'ok' });
      await handleAdmin(data, url);
      if (url.searchParams.has('doc')) catalog.requireActive(url.searchParams.get('doc')!);
      if (url.pathname.startsWith('/api/history')) catalog.requireActive(url.searchParams.get('doc') || 'default-doc');
      if (url.pathname.startsWith('/api/images/')) catalog.requireStorageActive(url.pathname.split('/')[3]);

      await handleImages(data, url);

      const routes: Record<string, string> = {
        '/api/metrics': 'GET',
        '/api/history': 'GET',
        '/api/history/preview': 'GET',
        '/api/history/metadata': 'POST',
        '/api/history/compare': 'GET',
        '/api/history/revision': 'GET',
        '/api/history/restore': 'POST',
      };
      if (!routes[url.pathname]) replyJson(response, { error: 'not-found' }, 404);
      requireHttpMethod(request, response, routes[url.pathname]);
      if (url.searchParams.has('doc')) requireDocumentName(url.searchParams.get('doc')!);

      if (url.pathname === '/api/metrics' && request.method === 'GET') {
        if (security.publicDemo) replyJson(response, { error: 'not-found' }, 404);
        replyJson(response, metrics);
      }

      if (url.pathname === '/api/history' && request.method === 'GET') {
        const docName = url.searchParams.get('doc') || 'default-doc';
        replyJson(response, await versions.list(docName, instance.documents.get(docName)));
      }

      if (url.pathname === '/api/history/preview' && request.method === 'GET') {
        const docName = url.searchParams.get('doc') || 'default-doc';
        const id = url.searchParams.get('id') || '';
        replyJson(response, await versions.preview(docName, id, instance.documents.get(docName)));
      }

      if (url.pathname === '/api/history/metadata' && request.method === 'POST') {
        let result: Awaited<ReturnType<VersionHistoryService<Y.Doc>['updateMetadata']>>;
        try {
          const body = await readJsonBody(request);
          if (typeof body.docName !== 'string' || !body.docName || typeof body.id !== 'string' || !body.id) {
            throw new HistoryMetadataError('invalid-metadata');
          }
          requireDocumentName(body.docName);
          catalog.requireActive(body.docName);
          result = await versions.updateMetadata(body.docName, body.id, body);
        } catch (error) {
          if (error instanceof RequestError) throw error;
          if (error instanceof DocumentDeletedError) throw error;
          if (error instanceof HistoryMetadataError)
            replyJson(response, { applied: false, error: error.reason }, historyMetadataStatus[error.reason]);
          replyJson(response, { applied: false, error: 'metadata-save-failed' }, 503);
        }
        replyJson(response, { applied: true, ...result });
      }

      if (
        (url.pathname === '/api/history/compare' || url.pathname === '/api/history/revision') &&
        request.method === 'GET'
      ) {
        const docName = url.searchParams.get('doc') || 'default-doc';
        let result: unknown;
        try {
          const getDocument = () => {
            const document = instance.documents.get(docName);
            // Hocuspocus registers documents before their persisted state has loaded.
            return document?.isLoading ? undefined : document;
          };
          result = url.pathname.endsWith('/revision')
            ? await versions.revision(docName, getDocument)
            : await versions.compare(
                docName,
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

      if (url.pathname === '/api/history/restore' && request.method === 'POST') {
        const body = await readJsonBody(request);
        const docName = typeof body.docName === 'string' ? body.docName : 'default-doc';
        requireDocumentName(docName);
        catalog.requireActive(docName);
        const id = typeof body.id === 'string' ? body.id : '';
        const userId = typeof body.userId === 'string' && body.userId.length <= 100 ? body.userId : '';
        let bytes: number | undefined;
        try {
          const contract = readContract(body.contract);
          validateContract(contract, docName);
          if (typeof body.precondition !== 'string' || !body.precondition)
            throw new RestoreConflict('missing-or-invalid-precondition');
          const direct = await instance.openDirectConnection(docName);
          let failed = false;
          try {
            bytes = await versions.restore(docName, id, direct.document!, userId, contract, body.precondition);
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
          if (error instanceof DocumentDeletedError) throw error;
          if (error instanceof RestoreConflict)
            replyJson(response, { ok: false, applied: false, error: error.reason }, 409);
          if (error instanceof RestoreWriteError)
            replyJson(response, { ok: false, applied: error.applied, error: error.message }, 503);
          if (error instanceof CompatibilityError) replyJson(response, { ok: false, error: error.reason }, 409);
          replyJson(
            response,
            {
              ok: false,
              applied: bytes !== undefined,
              error: bytes !== undefined ? 'restore-applied-history-unavailable' : 'restore-save-failed',
            },
            503,
          );
        }
        if (bytes !== undefined) metrics.persistenceBytesWritten += bytes;
        replyJson(response, { ok: true, applied: bytes !== undefined });
      }
    } catch (error) {
      if (error === undefined) throw undefined;
      if (error instanceof DocumentDeletedError) replyJson(response, { error: error.reason }, 410);
      if (error instanceof CompatibilityError || error instanceof RestoreGenerationError)
        replyJson(response, { error: error.reason }, 409);
      if (error instanceof RequestError) {
        if (error.status === 429) response.setHeader('Retry-After', '60');
        if (error.status === 413) {
          // Drain a rejected raw upload so the client can receive the 413 response.
          // Closing its socket while it is still sending produces ECONNRESET instead.
          if (request.url?.startsWith('/api/images?')) request.resume();
          else response.setHeader('Connection', 'close');
        }
        replyJson(response, { error: error.reason }, error.status);
      }
      console.error('[HTTP] Request failed', error instanceof Error ? error.name : 'UnknownError');
      replyJson(response, { error: 'service-unavailable' }, 503);
    }
  };
}
