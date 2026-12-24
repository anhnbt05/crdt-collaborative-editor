import { once } from 'node:events';
import type { onRequestPayload } from '@hocuspocus/server';
import type { AccessService } from '../../application/ports/access';
import type { AiDelegationBroker } from '../../application/ports/ai';
import { readRequestBody, RequestError } from '../security/requestSecurity';

const id = '[A-Za-z0-9_-]{1,200}';
const routes = [
  { path: /^\/v1\/session$/, methods: ['POST'] },
  { path: /^\/v1\/conversations$/, methods: ['POST'] },
  { path: new RegExp(`^/v1/conversations/${id}$`), methods: ['GET', 'DELETE'] },
  { path: new RegExp(`^/v1/conversations/${id}/messages$`), methods: ['POST'] },
  {
    path: new RegExp(`^/v1/actions/(${id})/confirm$`),
    methods: ['POST'],
    confirm: true,
  },
  { path: new RegExp(`^/v1/actions/${id}$`), methods: ['DELETE'] },
];

export function createAiGatewayHttp(
  endpoint: string | undefined,
  access: AccessService | undefined,
  broker: AiDelegationBroker | undefined,
  requestUpstream: typeof fetch = fetch,
) {
  return async ({ request, response }: onRequestPayload, url: URL) => {
    if (!url.pathname.startsWith('/ai-api/')) return;
    if (!endpoint || !access || !broker)
      throw new RequestError(503, 'service_unavailable');
    const path = url.pathname.slice('/ai-api'.length);
    const route = routes.find((route) => route.path.test(path));
    if (url.search || !route) throw new RequestError(404, 'not-found');
    if (!route.methods.includes(request.method ?? ''))
      throw new RequestError(405, 'method-not-allowed');
    if (request.headers['x-syncwrite-ai'] !== '1')
      throw new RequestError(403, 'ai-request-header-required');
    const controller = new AbortController();
    const disconnected = () => controller.abort();
    request.once('aborted', disconnected);
    response.once('close', disconnected);
    const timer = setTimeout(disconnected, 180_000);
    let token: string | undefined;
    try {
      token = await broker.issue(
        access.token(request.headers.cookie),
        route.confirm ? route.path.exec(path)![1] : undefined,
      );
      const body =
        request.method === 'POST'
          ? await readRequestBody(request, 8 * 1024 * 1024)
          : undefined;
      if (
        body?.length &&
        request.headers['content-type']?.split(';')[0] !== 'application/json'
      )
        throw new RequestError(415, 'json-content-type-required');
      if (request.headers['content-encoding'])
        throw new RequestError(415, 'json-content-type-required');
      const upstream = await requestUpstream(endpoint + path, {
        method: request.method,
        body: body?.length ? new Uint8Array(body) : undefined,
        redirect: 'error',
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body?.length ? { 'Content-Type': 'application/json' } : {}),
        },
      });
      const retryAfter = upstream.headers.get('retry-after');
      response.writeHead(upstream.status, {
        'Content-Type':
          upstream.headers.get('content-type') ?? 'application/json',
        'Cache-Control': 'no-store',
        'X-Accel-Buffering': 'no',
        ...(retryAfter && /^\d{1,6}$/.test(retryAfter) ? { 'Retry-After': retryAfter } : {}),
      });
      if (upstream.body) {
        const reader = upstream.body.getReader();
        try {
          for (;;) {
            const next = await reader.read();
            if (next.done) break;
            if (!response.write(Buffer.from(next.value)))
              await once(response, 'drain', { signal: controller.signal });
          }
        } finally {
          await reader.cancel().catch(() => {});
        }
      }
      response.end();
    } catch (error) {
      if (response.headersSent || response.destroyed) {
        response.destroy();
      } else if (error instanceof RequestError) {
        throw error;
      } else {
        throw new RequestError(503, 'service_unavailable');
      }
    } finally {
      clearTimeout(timer);
      request.off('aborted', disconnected);
      response.off('close', disconnected);
      controller.abort();
      if (token) broker.revoke(token);
    }
    throw undefined;
  };
}
