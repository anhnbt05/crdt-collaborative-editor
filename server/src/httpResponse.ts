import type { IncomingMessage, ServerResponse } from 'node:http';

export function replyJson(response: ServerResponse, body: unknown, status = 200): never {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(body));
  // Hocuspocus uses a falsy rejection to skip its default HTTP response.
  throw undefined;
}

export function requireHttpMethod(request: IncomingMessage, response: ServerResponse, method: string): void {
  if (request.method === method) return;
  response.setHeader('Allow', method);
  replyJson(response, { error: 'method-not-allowed' }, 405);
}
