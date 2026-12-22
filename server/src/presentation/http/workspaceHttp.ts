import type { onRequestPayload } from '@hocuspocus/server';
import type { AccessService } from '../../application/ports/access';
import type { WorkspaceService } from '../../application/ports/workspace';
import type { ImageStore } from '../../application/ports/imageStore';
import type { DocumentAdminService } from '../../application/services/documentAdmin';
import { MAX_IMAGE_BYTES } from '../../../../shared/images';
import { readJsonBody, readRequestBody, RequestError } from '../security/requestSecurity';
import { replyJson, requireHttpMethod } from './httpResponse';
import { workspaceQuery } from '../../domain/pagination';

export function createWorkspaceHttpHandler(
  workspace: WorkspaceService | undefined,
  access: AccessService | undefined,
  backgrounds: ImageStore,
  admin: DocumentAdminService,
  keyOf: (id: string) => string,
  changed: () => Promise<void> | void,
  rename?: (name: string, title: string, token: string) => Promise<void>,
) {
  return async ({ request, response }: onRequestPayload, url: URL) => {
    if (!workspace || !access) return;
    const cookie = access.token(request.headers.cookie);
    if (url.pathname === '/api/workspace') {
      if (request.method === 'GET')
        replyJson(
          response,
          await workspace.overview(cookie, url.searchParams.get('includeDocuments') !== 'false'),
        );
      requireHttpMethod(request, response, 'POST');
      replyJson(response, await workspace.update(cookie, await readJsonBody(request)));
    }
    if (url.pathname === '/api/workspace/documents') {
      requireHttpMethod(request, response, 'GET');
      replyJson(response, await workspace.documents(cookie, workspaceQuery(url.searchParams)));
    }
    if (url.pathname === '/api/workspace/invitations') {
      requireHttpMethod(request, response, 'POST');
      const body = await readJsonBody(request);
      if (typeof body.id !== 'string' || typeof body.accept !== 'boolean')
        throw new RequestError(400, 'invalid-invitation');
      await workspace.acceptInvitation(cookie, body.id, body.accept);
      await changed();
      replyJson(response, { ok: true });
    }
    if (url.pathname === '/api/workspace/notifications') {
      requireHttpMethod(request, response, 'POST');
      await workspace.readNotifications(cookie);
      replyJson(response, { ok: true });
    }
    const remove = /^\/api\/documents\/([^/]+)$/.exec(url.pathname);
    const titleRoute = /^\/api\/documents\/([^/]+)\/title$/.exec(url.pathname);
    if (titleRoute && rename) {
      requireHttpMethod(request, response, 'POST');
      const body = await readJsonBody(request);
      if (typeof body.title !== 'string' || !body.title.trim() || body.title.trim().length > 80)
        throw new RequestError(400, 'invalid-name');
      await rename(decodeURIComponent(titleRoute[1]), body.title.trim(), cookie);
      replyJson(response, { applied: true });
    }
    if (remove && request.method === 'DELETE') {
      const id = decodeURIComponent(remove[1]);
      await access.require(id, cookie, 'owner');
      const body = await readJsonBody(request);
      const result = await admin.delete(keyOf(id), body.confirmation);
      await workspace.deleted(id);
      await changed();
      replyJson(response, result, result.cleanupPending ? 202 : 200);
    }
    if (url.pathname === '/api/workspace/background') {
      requireHttpMethod(request, response, 'POST');
      const id = await workspace.workspaceId(cookie);
      if (request.headers['content-encoding']) throw new RequestError(415, 'unsupported-image');
      const bytes = await readRequestBody(request, MAX_IMAGE_BYTES, 'image-too-large');
      await workspace.workspaceId(cookie);
      const src = await backgrounds.store(
        id,
        bytes,
        request.headers['content-type']?.split(';')[0] || '',
      );
      replyJson(response, { src: src.replace('/api/images/', '/api/workspace/background/') }, 201);
    }
    if (url.pathname.startsWith('/api/workspace/background/')) {
      requireHttpMethod(request, response, 'GET');
      const id = await workspace.workspaceId(cookie);
      if (url.pathname.split('/')[4] !== keyOf(id)) throw new RequestError(403, 'access-denied');
      const image = await backgrounds.load(
        url.pathname.replace('/api/workspace/background/', '/api/images/'),
      );
      await workspace.workspaceId(cookie);
      response.writeHead(200, {
        'Content-Type': image.contentType,
        'Cache-Control': 'no-store',
        'Content-Security-Policy': "default-src 'none'",
      });
      response.end(image.bytes);
      throw undefined;
    }
  };
}
