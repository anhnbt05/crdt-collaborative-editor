import type { onRequestPayload } from '@hocuspocus/server';
import { AdminAccess, type DocumentAdminService } from './documentAdmin';
import { readJsonBody, RequestError } from './security';
import { replyJson, requireHttpMethod } from './httpResponse';

export function createAdminHttpHandler(access: AdminAccess, documents: DocumentAdminService) {
  return async ({ request, response }: onRequestPayload, url: URL): Promise<void> => {
    if (!url.pathname.startsWith('/api/admin/')) return;
    try { access.require(request); }
    catch (error) {
      if (error instanceof RequestError && error.status === 401) response.setHeader('WWW-Authenticate', 'Bearer');
      throw error;
    }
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
  };
}
