import type { onRequestPayload } from '@hocuspocus/server';
import type { AdminAccess } from './adminAccess';
import type { DocumentAdminService } from '../../application/services/documentAdmin';
import {
  DocumentAdminError,
  type DocumentAdminErrorReason,
} from '../../domain/documentAdminErrors';
import { readJsonBody, RequestError } from '../security/requestSecurity';
import { replyJson, requireHttpMethod } from './httpResponse';

const errorStatus: Record<DocumentAdminErrorReason, number> = {
  'invalid-storage-key': 400,
  'invalid-user-id': 400,
  'invalid-admin-query': 400,
  'document-not-found': 404,
  'user-not-found': 404,
  'user-has-active-documents': 409,
  'delete-confirmation-required': 400,
  'admin-storage-not-supported': 501,
};

export function createAdminHttpHandler(
  access: AdminAccess,
  documents: DocumentAdminService,
  accessChanged?: () => void | Promise<void>,
) {
  return async ({ request, response }: onRequestPayload, url: URL): Promise<void> => {
    if (!url.pathname.startsWith('/api/admin/')) return;
    const actor = await access.require(request);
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
      if (deletion) {
        requireHttpMethod(request, response, 'DELETE');
        const body = await readJsonBody(request);
        const result = await documents.delete(deletion[1], body.confirmation);
        replyJson(response, result, result.cleanupPending ? 202 : 200);
      }
      if (url.pathname === '/api/admin/users') {
        requireHttpMethod(request, response, 'GET');
        const parameters = url.searchParams;
        replyJson(
          response,
          await documents.listUsers({
            q: parameters.get('q') || '',
            page: Number(parameters.get('page') || 1),
            pageSize: Number(parameters.get('pageSize') || 25),
          }),
        );
      }
      const revokeMatch = /^\/api\/admin\/users\/([a-f0-9-]{36})\/revoke-sessions$/i.exec(
        url.pathname,
      );
      if (revokeMatch) {
        requireHttpMethod(request, response, 'POST');
        const result = await documents.revokeUserSessions(revokeMatch[1]);
        await accessChanged?.();
        replyJson(response, result);
      }
      const userMatch = /^\/api\/admin\/users\/([a-f0-9-]{36})$/i.exec(url.pathname);
      if (userMatch) {
        if (request.method === 'PATCH') {
          const body = await readJsonBody(request);
          const result = await documents.updateUser(userMatch[1], {
            name: body.name,
            newPassword: body.newPassword,
          });
          await accessChanged?.();
          replyJson(response, result);
        }
        if (request.method === 'DELETE') {
          if (userMatch[1] === actor.id) throw new RequestError(409, 'admin-self-delete');
          const body = await readJsonBody(request);
          const result = await documents.deleteUser(userMatch[1], body.confirmation);
          await accessChanged?.();
          replyJson(response, result);
        }
        requireHttpMethod(request, response, 'PATCH');
      }
      throw new RequestError(404, 'not-found');
    } catch (error) {
      if (error instanceof DocumentAdminError)
        throw new RequestError(errorStatus[error.reason], error.reason);
      throw error;
    }
  };
}
