import type { onRequestPayload } from '@hocuspocus/server';
import type { ServerResponse } from 'node:http';
import type { ServerMetrics } from './createServer';
import { HistoryMetadataError } from './history';
import { RestoreConflict, RestoreWriteError, VersionHistoryService } from './versionHistory';
import { CompatibilityError, RestoreGenerationError, readContract, readContractParameters, readRestoreGeneration, type CollaborationContract } from '../../shared/compatibility';
import { FileImageStore, readImageBody } from './images';
import { HistoryComparisonError } from './historyComparison';
import { readJsonBody, RequestError, RequestSecurity, requireDocumentName } from './security';

interface HttpDependencies {
  versions: VersionHistoryService;
  security: RequestSecurity;
  metrics: ServerMetrics;
  images: FileImageStore;
  validateContract: (contract: CollaborationContract | null, name: string) => void;
}

function replyJson(response: ServerResponse, body: unknown, status = 200): never {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(body));
  // Hocuspocus uses a falsy rejection to skip its default HTTP response.
  throw undefined;
}

/** All HTTP routes share validation and safe error handling before touching document services. */
export function createHttpHandler({ versions, security, metrics, validateContract, images }: HttpDependencies) {
  return async (data: onRequestPayload) => {
    const { request, response, instance } = data;
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('X-Robots-Tag', 'noindex, nofollow');
    try {
      security.checkRequest(request);
      const url = new URL(request.url ?? '/', 'http://localhost');

      if (url.pathname === '/healthz' && request.method === 'GET') replyJson(response, { status: 'ok' });

      if (url.pathname.startsWith('/api/images/')) {
        if (request.method !== 'GET') { response.setHeader('Allow', 'GET'); replyJson(response, { error: 'method-not-allowed' }, 405); }
        const image = await images.load(url.pathname);
        response.writeHead(200, { 'Content-Type': image.contentType, 'Content-Length': image.bytes.length,
          'Cache-Control': 'private, max-age=31536000, immutable', 'Content-Security-Policy': "default-src 'none'" });
        response.end(image.bytes);
        throw undefined;
      }

      if (url.pathname === '/api/images') {
        if (request.method !== 'POST') { response.setHeader('Allow', 'POST'); replyJson(response, { error: 'method-not-allowed' }, 405); }
        const docId = url.searchParams.get('doc') || '';
        requireDocumentName(docId);
        const validateUpload = async () => {
          const document = instance.documents.get(docId);
          if (!document || document.isLoading || versions.isRestoring(docId)) throw new RequestError(409, 'open-document-required');
          validateContract(readContractParameters(url.searchParams), docId);
          await versions.ready(docId);
          const parameter = url.searchParams.get('restoreGeneration') || '';
          const generation = /^(0|[1-9]\d*)$/.test(parameter) ? readRestoreGeneration(Number(parameter)) : null;
          if (generation === null) throw new RequestError(409, 'invalid-restore-generation');
          versions.requireGeneration(docId, generation);
        };
        await validateUpload();
        const bytes = await readImageBody(request);
        await validateUpload();
        const src = await images.store(docId, bytes, request.headers['content-type']?.split(';')[0].trim().toLowerCase() || '');
        await validateUpload();
        replyJson(response, { src }, 201);
      }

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
      if (request.method !== routes[url.pathname]) {
        response.setHeader('Allow', routes[url.pathname]);
        replyJson(response, { error: 'method-not-allowed' }, 405);
      }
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
        let result: Awaited<ReturnType<VersionHistoryService['updateMetadata']>>;
        try {
          const body = await readJsonBody(request);
          if (typeof body.docName !== 'string' || !body.docName || typeof body.id !== 'string' || !body.id) {
            throw new HistoryMetadataError('invalid-metadata');
          }
          requireDocumentName(body.docName);
          result = await versions.updateMetadata(body.docName, body.id, body);
        } catch (error) {
          if (error instanceof RequestError) throw error;
          if (error instanceof HistoryMetadataError)
            replyJson(response, { applied: false, error: error.reason }, error.status);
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
            replyJson(response, { error: error.reason }, error.status);
          if (error instanceof CompatibilityError) replyJson(response, { error: error.reason }, 409);
          replyJson(response, { error: 'comparison-unavailable' }, 503);
        }
        replyJson(response, result);
      }

      if (url.pathname === '/api/history/restore' && request.method === 'POST') {
        const body = await readJsonBody(request);
        const docName = typeof body.docName === 'string' ? body.docName : 'default-doc';
        requireDocumentName(docName);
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
      if (error instanceof CompatibilityError || error instanceof RestoreGenerationError) replyJson(response, { error: error.reason }, 409);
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
