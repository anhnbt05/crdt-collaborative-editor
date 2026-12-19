import type { onRequestPayload } from '@hocuspocus/server';
import type * as Y from 'yjs';
import { createHistoryHttpHandler } from './historyHttp';
import type { ServerMetrics } from '../../application/ports/serverMetrics';
import type { VersionHistoryService } from '../../application/services/versionHistory';
import { CompatibilityError, RestoreGenerationError, type CollaborationContract } from '../../../../shared/compatibility';
import type { ImageStore } from '../../application/ports/imageStore';
import { createImageHttpHandler } from './imageHttp';
import { replyJson, requireHttpMethod } from './httpResponse';
import { RequestError, RequestSecurity } from '../security/requestSecurity';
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
  const handleHistory = createHistoryHttpHandler({ versions, catalog, metrics, validateContract });
  const handleImages = createImageHttpHandler({ images, versions, validateContract });
  const handleAdmin = createAdminHttpHandler(adminAccess, admin);
  return async (data: onRequestPayload) => {
    const { request, response } = data;
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('X-Robots-Tag', 'noindex, nofollow');
    try {
      security.checkRequest(request);
      const url = new URL(request.url ?? '/', 'http://localhost');
      await catalog.ready();

      if (url.pathname === '/healthz' && request.method === 'GET') replyJson(response, { status: 'ok' });
      await handleAdmin(data, url);
      await handleHistory(data, url);

      const queryDoc = url.searchParams.get('doc');
      if (url.pathname === '/api/images' && queryDoc) catalog.requireActive(queryDoc);
      if (url.pathname.startsWith('/api/images/')) catalog.requireStorageActive(url.pathname.split('/')[3]);

      await handleImages(data, url);

      if (url.pathname === '/api/metrics') {
        requireHttpMethod(request, response, 'GET');
        if (security.publicDemo) replyJson(response, { error: 'not-found' }, 404);
        replyJson(response, metrics);
      }
      replyJson(response, { error: 'not-found' }, 404);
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
