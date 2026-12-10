import type { onRequestPayload } from '@hocuspocus/server';
import type { AdminAccess } from './adminAccess';
import type { DocumentAdminService } from '../../application/services/documentAdmin';
import { DocumentAdminError, type DocumentAdminErrorReason } from '../../domain/documentAdminErrors';
import { readJsonBody, RequestError } from '../security/requestSecurity';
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
        const parameters = url.searchParams;
        replyJson(
          response,
          await documents.list({
            q: parameters.get('q') || '',
            status: parameters.get('status') || 'active',
            page: Number(parameters.get('page') || 1),
            pageSize: Number(parameters.get('pageSize') || 25),
          }),
        );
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
