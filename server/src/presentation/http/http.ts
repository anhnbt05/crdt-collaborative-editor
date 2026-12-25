import type { AccessService } from '../../application/ports/access';
import { createAccessHttpHandler } from './accessHttp';
import { createWorkspaceHttpHandler } from './workspaceHttp';
import type { AuthFeatures } from '../../../../shared/access';
import type { WorkspaceService } from '../../application/ports/workspace';
import { ImageStorageError } from '../../domain/imageErrors';
import type { onRequestPayload } from '@hocuspocus/server';
import type * as Y from 'yjs';
import { createHistoryHttpHandler } from './historyHttp';
import type { ServerMetrics } from '../../application/ports/serverMetrics';
import type { VersionHistoryService } from '../../application/services/versionHistory';
import {
  CompatibilityError,
  RestoreGenerationError,
  type CollaborationContract,
} from '../../../../shared/compatibility';
import type { ImageStore } from '../../application/ports/imageStore';
import { createImageHttpHandler } from './imageHttp';
import { replyJson, requireHttpMethod } from './httpResponse';
import { RequestError, RequestSecurity } from '../security/requestSecurity';
import { DocumentDeletedError } from '../../../../shared/documentAdmin';
import type { DocumentAvailability } from '../../application/ports/documentCatalog';
import type { DocumentAdminService } from '../../application/services/documentAdmin';
import type { AdminAccess } from './adminAccess';
import { createAdminHttpHandler } from './adminHttp';
import type { AiDelegationBroker } from '../../application/ports/ai';
import { createAiGatewayHttp } from './aiGatewayHttp';
import { createAiBackendHttp } from './aiBackendHttp';
import type { AiDocumentsApplication } from '../../application/ports/aiDocuments';
import type { AiSharingApplication } from '../../application/ports/aiSharing';
import type { DocumentSearchApplication } from '../../application/ports/documentSearch';

const identityMutations = new Set([
  '/api/auth/sign-in/email',
  '/api/auth/sign-in/username',
  '/api/auth/sign-out',
  '/api/auth/change-password',
  '/api/auth/revoke-session',
  '/api/auth/revoke-sessions',
  '/api/auth/revoke-other-sessions',
  '/api/auth/update-user',
]);

interface HttpDependencies {
  aiServiceUrl?: string;
  aiDelegations?: AiDelegationBroker;
  aiDocuments?: AiDocumentsApplication;
  aiSharing?: AiSharingApplication;
  aiSearch?: DocumentSearchApplication;
  onApiActivity?: () => void;
  access?: AccessService;
  accessChanged: () => void | Promise<void>;
  workspace?: WorkspaceService;
  backgrounds?: ImageStore;
  keyOf?: (id: string) => string;
  authRequest?: (data: onRequestPayload, url: URL) => Promise<void>;
  authFeatures?: AuthFeatures;
  documentCreated?: (name: string, title?: string) => Promise<void>;
  renameDocument?: (
    name: string,
    title: string,
    token: string,
  ) => Promise<void>;
  versions: VersionHistoryService<Y.Doc>;
  security: RequestSecurity;
  metrics: ServerMetrics;
  images: ImageStore;
  catalog: DocumentAvailability;
  admin: DocumentAdminService;
  adminAccess: AdminAccess;
  validateContract: (
    contract: CollaborationContract | null,
    name: string,
  ) => void;
}

/** All HTTP routes share validation and safe error handling before touching document services. */
export function createHttpHandler({
  aiServiceUrl,
  aiDelegations,
  aiDocuments,
  aiSharing,
  aiSearch,
  onApiActivity,
  versions,
  security,
  metrics,
  validateContract,
  images,
  catalog,
  admin,
  adminAccess,
  access,
  accessChanged,
  workspace,
  backgrounds,
  keyOf,
  authRequest,
  authFeatures,
  documentCreated,
  renameDocument,
}: HttpDependencies) {
  const handleAiGateway = createAiGatewayHttp(
    aiServiceUrl,
    access,
    aiDelegations,
  );
  const handleAiBackend = createAiBackendHttp(
    aiDelegations,
    aiDocuments,
    aiSharing,
    aiSearch,
  );
  const handleHistory = createHistoryHttpHandler({
    versions,
    catalog,
    metrics,
    validateContract,
    access,
  });
  const handleImages = createImageHttpHandler({
    images,
    versions,
    validateContract,
    access,
  });
  const handleAdmin = createAdminHttpHandler(adminAccess, admin, accessChanged);
  const handleAccess = createAccessHttpHandler(
    access,
    accessChanged,
    (name) => catalog.requireActive(name),
    authFeatures,
    documentCreated,
    workspace ? (token) => workspace.preferences(token) : undefined,
  );
  const handleWorkspace =
    backgrounds && keyOf
      ? createWorkspaceHttpHandler(
          workspace,
          access,
          backgrounds,
          admin,
          keyOf,
          accessChanged,
          renameDocument,
        )
      : undefined;
  return async (data: onRequestPayload) => {
    const { request, response } = data;
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('X-Robots-Tag', 'noindex, nofollow');
    try {
      security.checkRequest(request);
      const url = new URL(request.url ?? '/', 'http://localhost');
      if (url.pathname.startsWith('/api/') && url.pathname !== '/api/readiness')
        onApiActivity?.();
      await catalog.ready();
      await handleAiGateway(data, url);
      await handleAiBackend(data, url);

      if (url.pathname === '/healthz' && request.method === 'GET')
        replyJson(response, { status: 'ok' });
      try {
        await authRequest?.(data, url);
      } catch (error) {
        if (
          error === undefined &&
          request.method === 'POST' &&
          response.statusCode < 400 &&
          identityMutations.has(url.pathname)
        )
          await accessChanged();
        throw error;
      }
      await handleWorkspace?.(data, url);
      await handleAccess(data, url);
      await handleAdmin(data, url);
      await handleHistory(data, url);

      const queryDoc = url.searchParams.get('doc');
      if (url.pathname === '/api/images' && queryDoc)
        catalog.requireActive(queryDoc);
      if (url.pathname.startsWith('/api/images/'))
        catalog.requireStorageActive(url.pathname.split('/')[3]);

      await handleImages(data, url);

      if (url.pathname === '/api/metrics') {
        requireHttpMethod(request, response, 'GET');
        if (security.publicDemo)
          replyJson(response, { error: 'not-found' }, 404);
        replyJson(response, metrics);
      }
      replyJson(response, { error: 'not-found' }, 404);
    } catch (error) {
      if (error === undefined) throw undefined;
      if (error instanceof DocumentDeletedError)
        replyJson(response, { error: error.reason }, 410);
      if (error instanceof ImageStorageError)
        replyJson(
          response,
          { error: error.reason },
          error.reason === 'image-not-found'
            ? 404
            : error.reason === 'unsupported-image'
              ? 415
              : 413,
        );
      if (
        error instanceof CompatibilityError ||
        error instanceof RestoreGenerationError
      )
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
      console.error(
        '[HTTP] Request failed',
        error instanceof Error ? error.name : 'UnknownError',
      );
      replyJson(response, { error: 'service-unavailable' }, 503);
    }
  };
}
