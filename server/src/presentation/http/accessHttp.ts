import type { onRequestPayload } from '@hocuspocus/server';
import type { AccessService } from '../../application/ports/access';
import type { PersonalWorkspace } from '../../../../shared/workspace';
import type { AuthFeatures } from '../../../../shared/access';
import { readJsonBody, RequestError, requireDocumentName } from '../security/requestSecurity';
import { replyJson, requireHttpMethod } from './httpResponse';

export function createAccessHttpHandler(
  access: AccessService | undefined,
  changed: () => void | Promise<void>,
  requireActive: (name: string) => void,
  features?: AuthFeatures,
  documentCreated?: (name: string, title?: string) => Promise<void>,
  preferences?: (token: string) => Promise<PersonalWorkspace>,
) {
  return async ({ request, response }: onRequestPayload, url: URL) => {
    const path = url.pathname;
    const token = access?.token(request.headers.cookie) ?? '';
    if (path === '/api/auth/session') {
      requireHttpMethod(request, response, 'GET');
      const account = (await access?.account(token)) ?? null;
      replyJson(response, {
        enabled: !!access,
        account,
        ...(features ? { features } : {}),
        ...(account && account.systemRole !== 'admin' && preferences
          ? { workspace: await preferences(token) }
          : {}),
      });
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
      const session = await (path.endsWith('register')
        ? access.register(body, token)
        : access.login(body, token));
      cookie(session.token, 604800);
      await changed();
      replyJson(response, { account: session.account });
    }
    if (path === '/api/auth/logout') {
      requireHttpMethod(request, response, 'POST');
      await access.logout(token);
      cookie('', 0);
      await changed();
      replyJson(response, { ok: true });
    }
    if (path === '/api/auth/account') {
      requireHttpMethod(request, response, 'POST');
      const account = await access.update(token, await readJsonBody(request));
      await changed();
      replyJson(response, { account });
    }
    if (path === '/api/documents') {
      requireHttpMethod(request, response, 'POST');
      const body =
        Number(request.headers['content-length'] || 0) > 0 || request.headers['transfer-encoding']
          ? await readJsonBody(request)
          : {};
      const title = typeof body.title === 'string' ? body.title : undefined;
      const docName = await access.create(token, title);
      await documentCreated?.(docName, title);
      replyJson(response, { docName }, 201);
    }
    if (path === '/api/documents/accept') {
      requireHttpMethod(request, response, 'POST');
      const name = url.searchParams.get('doc') ?? '';
      requireDocumentName(name);
      const body = await readJsonBody(request);
      requireActive(name);
      const result = await access.accept(name, token, body.invitation);
      await changed();
      replyJson(response, result);
    }
    if (path === '/api/documents/access' || path === '/api/documents/comments') {
      const name = url.searchParams.get('doc') ?? '';
      requireDocumentName(name);
      await access.require(name, token);
      // Owners can still discover their role after a tombstone to open local draft recovery.
      if (request.method === 'GET' && path.endsWith('access'))
        replyJson(response, await access.info(name, token));
      requireActive(name);
      if (request.method === 'GET')
        replyJson(
          response,
          await access.comments(
            name,
            token,
            undefined,
            url.searchParams.has('limit') || url.searchParams.has('cursor')
              ? commentQuery(url.searchParams)
              : undefined,
          ),
        );
      requireHttpMethod(request, response, 'POST');
      const body = await readJsonBody(request);
      requireActive(name);
      if (path.endsWith('comments')) replyJson(response, await access.comments(name, token, body));
      const result = await access.share(name, token, body);
      await changed();
      replyJson(response, result);
    }
    if (path.startsWith('/api/documents/') || path.startsWith('/api/auth/'))
      throw new RequestError(404, 'not-found');
  };
}
import { commentQuery } from '../../domain/pagination';
