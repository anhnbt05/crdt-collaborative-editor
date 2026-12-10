import type { onRequestPayload } from '@hocuspocus/server';
import type { AdminAccess } from './adminAccess';
import type { DocumentAdminService } from './documentAdmin';
import { DocumentAdminError, type DocumentAdminErrorReason } from './documentAdminErrors';
import { readJsonBody, RequestError } from './security';
import { replyJson, requireHttpMethod } from './httpResponse';

const errorStatus: Record<DocumentAdminErrorReason, number> = {
  'invalid-storage-key': 400,
  'invalid-admin-query': 400,
  'document-not-found': 404,
  'delete-confirmation-required': 400,
  'admin-storage-not-supported': 501,
};

export function createAdminHttpHandler(access: AdminAccess, documents: DocumentAdminService) {
  return async ({ request, response }: onRequestPayload, url: URL): Promise<void> => {
    if (!url.pathname.startsWith('/api/admin/')) return;
    try {
      access.require(request);
    } catch (error) {
      if (error instanceof RequestError && error.status === 401) response.setHeader('WWW-Authenticate', 'Bearer');
      throw error;
    }
    try {
      if (url.pathname === '/api/admin/documents') {
        requireHttpMethod(request, response, 'GET');
        replyJson(response, await documents.list(url.searchParams));
      }
      const deletion = /^\/api\/admin\/documents\/([a-f0-9]{64})$/.exec(url.pathname);
      if (!deletion) throw new RequestError(404, 'not-found');
      requireHttpMethod(request, response, 'DELETE');
      const body = await readJsonBody(request);
      const result = await documents.delete(deletion[1], body.confirmation);
      replyJson(response, result, result.cleanupPending ? 202 : 200);
    } catch (error) {
      if (error instanceof DocumentAdminError) throw new RequestError(errorStatus[error.reason], error.reason);
      throw error;
    }
  };
}
