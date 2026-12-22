import { DemoDocumentCapacity } from '../../server/src/infrastructure/collaboration/demoDocumentCapacity';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { request as httpRequest } from 'node:http';
import { createServer } from '../../server/src/bootstrap/createServer';
import {
  readSecurityEnvironment,
  type SecurityOptions,
} from '../../server/src/presentation/security/requestSecurity';

const cleanup: Array<() => Promise<unknown>> = [];
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

async function start(security: SecurityOptions = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'syncwrite-security-'));
  cleanup.push(() => rm(directory, { recursive: true, force: true }));
  const runtime = createServer({
    authentication: false,
    port: 0,
    dataDirectory: directory,
    quiet: true,
    stopOnSignals: false,
    security,
  });
  await runtime.server.listen(null, null, { maxPayload: 1024, perMessageDeflate: false });
  cleanup.push(() => runtime.server.destroy());
  return { ...runtime, directory };
}

it('fails closed on ambiguous production exposure', () => {
  expect(() => readSecurityEnvironment({ NODE_ENV: 'production' })).toThrow('Production requires');
  expect(() =>
    readSecurityEnvironment({
      NODE_ENV: 'production',
      CRDT_PUBLIC_DEMO: 'true',
      CRDT_ALLOWED_ORIGINS: 'http://example.com',
    }),
  ).toThrow();
  expect(() =>
    readSecurityEnvironment({ CRDT_ALLOWED_ORIGINS: 'https://example.com/path' }),
  ).toThrow();
  expect(
    readSecurityEnvironment({
      NODE_ENV: 'production',
      CRDT_PUBLIC_DEMO: 'true',
      CRDT_ALLOWED_ORIGINS: 'https://example.com',
    }),
  ).toEqual({ publicDemo: true, allowedOrigins: ['https://example.com'] });
});

it('protects reads and writes from foreign browser origins, hides demo metrics and rejects invalid routes', async () => {
  const { server } = await start({
    publicDemo: true,
    allowedOrigins: ['https://syncwrite.example.com'],
  });
  const base = server.httpURL;
  for (const route of [
    '/api/history?doc=sample',
    '/api/history/revision?doc=sample',
    '/api/history/preview?doc=sample&id=id',
  ]) {
    const rejected = await fetch(`${base}${route}`, {
      headers: { Origin: 'https://evil.example' },
    });
    expect(rejected.status).toBe(403);
    expect(rejected.headers.get('cache-control')).toBe('no-store');
    expect(rejected.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(rejected.headers.get('access-control-allow-origin')).toBeNull();
  }
  for (const route of ['/api/history/restore', '/api/history/metadata']) {
    expect(
      (
        await fetch(`${base}${route}`, {
          method: 'POST',
          headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' },
          body: '{}',
        })
      ).status,
    ).toBe(403);
  }
  expect(
    (
      await fetch(`${base}/api/history?doc=sample`, {
        headers: { Origin: 'https://syncwrite.example.com' },
      })
    ).status,
  ).toBe(200);
  expect(
    (await fetch(`${base}/api/history?doc=sample`, { headers: { 'Sec-Fetch-Site': 'cross-site' } }))
      .status,
  ).toBe(403);
  expect((await fetch(`${base}/api/metrics`)).status).toBe(404);
  expect((await fetch(`${base}/api/missing`)).status).toBe(404);
  expect((await fetch(`${base}/api/history?doc=sample`, { method: 'DELETE' })).status).toBe(405);
  expect((await fetch(`${base}/api/history?doc=${'x'.repeat(1025)}`)).status).toBe(400);
  expect((await fetch(`${base}/api/history?doc=%00`)).status).toBe(400);
  expect(server.documents.size).toBe(0);
});

it.each(['http://127.0.0.1:5173', 'https://syncwrite.example.com'])(
  'allows only top-level Google callback navigation through the cross-site guard for %s',
  async (origin) => {
    const { server } = await start({ allowedOrigins: [origin] });
    const navigation = {
      'Sec-Fetch-Site': 'cross-site',
      'Sec-Fetch-Mode': 'navigate',
      'Sec-Fetch-Dest': 'document',
    };
    const request = (path: string, method = 'GET', headers: Record<string, string> = navigation) =>
      new Promise<{ status: number; body: unknown }>((resolve, reject) => {
        const outgoing = httpRequest(server.httpURL + path, { method, headers }, (response) => {
          let body = '';
          response.setEncoding('utf8');
          response.on('data', (chunk) => {
            body += chunk;
          });
          response.on('error', reject);
          response.on('end', () =>
            resolve({ status: response.statusCode!, body: JSON.parse(body) }),
          );
        });
        outgoing.on('error', reject);
        outgoing.end();
      });
    const callback = '/api/auth/callback/google?state=synthetic-state&code=synthetic-code';
    expect(await request(callback)).toEqual({ status: 404, body: { error: 'not-found' } });
    for (const path of [
      callback,
      '/api/auth/sign-in/social',
      '/api/auth/sign-out',
      '/api/documents',
      '/api/history/restore',
    ]) {
      expect(await request(path, 'POST')).toEqual({
        status: 403,
        body: { error: 'cross-site-request' },
      });
    }
    for (const path of [
      '/api/auth/session',
      '/api/workspace',
      '/api/admin/documents',
      '/api/history?doc=sample',
      '/api/auth/callback/another-provider',
      '/api/auth/callback/google/extra',
    ]) {
      expect(await request(path)).toEqual({ status: 403, body: { error: 'cross-site-request' } });
    }
    for (const headers of [
      { ...navigation, 'Sec-Fetch-Mode': 'cors' },
      { ...navigation, 'Sec-Fetch-Dest': 'iframe' },
      { ...navigation, 'Sec-Fetch-Dest': 'image' },
      { 'Sec-Fetch-Site': 'cross-site' },
    ]) {
      expect(await request(callback, 'GET', headers)).toEqual({
        status: 403,
        body: { error: 'cross-site-request' },
      });
    }
    expect(
      await request(callback, 'GET', { ...navigation, Origin: 'https://foreign.example' }),
    ).toEqual({ status: 403, body: { error: 'origin-not-allowed' } });
    expect(server.documents.size).toBe(0);
  },
);

it('rejects invalid bodies before metadata or restore can touch documents', async () => {
  const { server } = await start();
  for (const route of ['restore', 'metadata']) {
    const post = (body: string, contentType = 'application/json') =>
      fetch(`${server.httpURL}/api/history/${route}`, {
        method: 'POST',
        headers: { 'Content-Type': contentType },
        body,
      });
    expect((await post('{}', 'text/plain')).status).toBe(415);
    for (const body of ['{broken', '[]', 'null', '42']) expect((await post(body)).status).toBe(400);
    expect((await post(JSON.stringify({ docName: 'x'.repeat(1025), id: 'id' }))).status).toBe(400);
    expect(
      (await post(JSON.stringify({ docName: 'sample', padding: 'x'.repeat(65536) }))).status,
    ).toBe(413);
  }
  expect(server.documents.size).toBe(0);
});

it('limits HTTP requests without trusting spoofed forwarded addresses', async () => {
  const { server } = await start({ requestsPerMinute: 2 });
  const url = `${server.httpURL}/healthz`;
  expect((await fetch(url)).status).toBe(200);
  expect((await fetch(url)).status).toBe(200);
  const denied = await fetch(url, { headers: { 'X-Forwarded-For': '203.0.113.1' } });
  expect(denied.status).toBe(429);
  expect(denied.headers.get('retry-after')).toBe('60');
});

function websocketRejection(url: string, origin?: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url, origin ? { origin } : {});
    socket.once('unexpected-response', (_request, response) => {
      response.resume();
      socket.terminate();
      resolve(response.statusCode!);
    });
    socket.once('error', reject);
    socket.once('open', () => {
      socket.close();
      reject(new Error('Unexpected accepted connection'));
    });
  });
}

it('rejects forbidden and missing origins before upgrading demo WebSockets', async () => {
  const { server } = await start({
    publicDemo: true,
    allowedOrigins: ['https://syncwrite.example.com'],
  });
  expect(await websocketRejection(server.webSocketURL, 'https://evil.example')).toBe(403);
  expect(await websocketRejection(server.webSocketURL)).toBe(403);
  expect(server.documents.size).toBe(0);
});

it('bounds raw WebSocket connections including those that never send a document name', async () => {
  const { server } = await start({ maxConnections: 1 });
  const socket = new WebSocket(server.webSocketURL);
  await new Promise<void>((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
  try {
    expect(await websocketRejection(server.webSocketURL)).toBe(503);
  } finally {
    socket.close();
  }
});

it('bounds concurrent demo room reservations', async () => {
  const { directory } = await start();
  const capacity = new DemoDocumentCapacity(directory, 1);
  const results = await Promise.allSettled([capacity.reserve('first'), capacity.reserve('second')]);
  expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  await expect(capacity.reserve('first')).resolves.toBeUndefined();
  await expect(capacity.reserve('second')).rejects.toMatchObject({
    reason: 'demo-capacity-reached',
  });
});

it('closes oversized WebSocket frames before decoding or loading a document', async () => {
  const { server } = await start({ maxPayloadBytes: 1024 });
  const socket = new WebSocket(server.webSocketURL);
  const closed = new Promise<number>((resolve) => socket.once('close', resolve));
  await new Promise<void>((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
  socket.send(Buffer.alloc(1025));
  expect(await closed).toBe(1009);
  expect(server.documents.size).toBe(0);
});
