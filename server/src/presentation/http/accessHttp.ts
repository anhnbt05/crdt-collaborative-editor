import type { onRequestPayload } from '@hocuspocus/server';
import type { AccessService } from '../../application/ports/access';
import { readJsonBody, RequestError, requireDocumentName } from '../security/requestSecurity';
import { replyJson, requireHttpMethod } from './httpResponse';

export function createAccessHttpHandler(
  access: AccessService | undefined,
  changed: () => void,
  requireActive: (name: string) => void,
) {
  return async ({ request, response }: onRequestPayload, url: URL) => {
    const path = url.pathname;
    const token = access?.token(request.headers.cookie) ?? '';
    if (path === '/api/auth/session') {
      requireHttpMethod(request, response, 'GET');
      replyJson(response, { enabled: !!access, account: access?.account(token) ?? null });
    }
    if (!access) return;
    const cookie = (value: string, age: number) =>
      response.setHeader(
        'Set-Cookie',
        `syncwrite_session=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`,
      );
    if (path === '/api/auth/register' || path === '/api/auth/login') {
      requireHttpMethod(request, response, 'POST');
      const body = await readJsonBody(request);
      const session = await (path.endsWith('register') ? access.register(body, token) : access.login(body, token));
      cookie(session.token, 604800);
      changed();
      replyJson(response, { account: session.account });
    }
    if (path === '/api/auth/logout') {
      requireHttpMethod(request, response, 'POST');
      access.logout(token);
      cookie('', 0);
      changed();
      replyJson(response, { ok: true });
    }
    if (path === '/api/auth/account') {
      requireHttpMethod(request, response, 'POST');
      const account = await access.update(token, await readJsonBody(request));
      changed();
      replyJson(response, { account });
    }
    if (path === '/api/documents') {
      requireHttpMethod(request, response, 'POST');
      replyJson(response, { docName: access.create(token) }, 201);
    }
    if (path === '/api/documents/accept') {
      requireHttpMethod(request, response, 'POST');
      const name = url.searchParams.get('doc') ?? '';
      requireDocumentName(name);
      const body = await readJsonBody(request);
      requireActive(name);
      const result = access.accept(name, token, body.invitation);
      changed();
      replyJson(response, result);
    }
    if (path === '/api/documents/access' || path === '/api/documents/comments') {
      const name = url.searchParams.get('doc') ?? '';
      requireDocumentName(name);
      access.require(name, token);
      // Owners can still discover their role after a tombstone to open local draft recovery.
      if (request.method === 'GET' && path.endsWith('access')) replyJson(response, access.info(name, token));
      requireActive(name);
      if (request.method === 'GET') replyJson(response, access.comments(name, token));
      requireHttpMethod(request, response, 'POST');
      const body = await readJsonBody(request);
      requireActive(name);
      if (path.endsWith('comments')) replyJson(response, access.comments(name, token, body));
      const result = access.share(name, token, body);
      changed();
      replyJson(response, result);
    }
    if (path.startsWith('/api/documents/') || path.startsWith('/api/auth/')) throw new RequestError(404, 'not-found');
  };
}
