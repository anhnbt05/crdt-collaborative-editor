import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

/** Local protocol fixture exercises discovery, PKCE, signed ID tokens and browser redirects. */
export async function startOidcProvider() {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test-key', alg: 'RS256', use: 'sig' };
  const codes = new Map<string, { nonce: string; challenge: string; redirectUri: string; subject: string }>();
  const controls = { available: true, claims: {} as Record<string, unknown>, tokenAuthMethods: undefined as string[] | undefined, clientSecret: '', lastTokenAuth: '' };
  let issuer = '';
  const server = createServer(async (request, response) => {
    if (!controls.available) { response.writeHead(503).end(); return; }
    const url = new URL(request.url ?? '/', issuer);
    const json = (body: unknown, status = 200) => { response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body)); };
    if (url.pathname === '/.well-known/openid-configuration') {
      json({ issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/jwks`, token_endpoint_auth_methods_supported: controls.tokenAuthMethods });
    } else if (url.pathname === '/jwks') {
      json({ keys: [jwk] });
    } else if (url.pathname === '/authorize') {
      const fields = [...url.searchParams].map(([key, value]) => `<input type="hidden" name="${key}" value="${value.replaceAll('&', '&amp;').replaceAll('\"', '&quot;')}">`).join('');
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(`<form action="/approve">${fields}<button name="subject" value="alice">Alice</button><button name="subject" value="bob">Bob</button><button name="subject" value="carol">Carol</button></form>`);
    } else if (url.pathname === '/approve') {
      const code = randomUUID();
      codes.set(code, { nonce: url.searchParams.get('nonce')!, challenge: url.searchParams.get('code_challenge')!, redirectUri: url.searchParams.get('redirect_uri')!, subject: url.searchParams.get('subject')! });
      const callback = new URL(url.searchParams.get('redirect_uri')!);
      callback.searchParams.set('code', code);
      callback.searchParams.set('state', url.searchParams.get('state')!);
      response.writeHead(302, { Location: callback.href }).end();
    } else if (url.pathname === '/token') {
      let body = '';
      for await (const chunk of request) body += chunk.toString();
      const parameters = new URLSearchParams(body);
      if (controls.clientSecret) {
        const expected = Buffer.from(new URLSearchParams({ value: 'test-client' }).toString().slice(6) + ':' + new URLSearchParams({ value: controls.clientSecret }).toString().slice(6)).toString('base64');
        controls.lastTokenAuth = request.headers.authorization === `Basic ${expected}` ? 'client_secret_basic' : parameters.get('client_secret') === controls.clientSecret ? 'client_secret_post' : '';
        if (!controls.lastTokenAuth || !(controls.tokenAuthMethods ?? ['client_secret_basic']).includes(controls.lastTokenAuth)) { json({ error: 'invalid_client' }, 401); return; }
      }
      const code = parameters.get('code') ?? '';
      const transaction = codes.get(code);
      codes.delete(code);
      if (!transaction || transaction.redirectUri !== parameters.get('redirect_uri') || transaction.challenge !== createHash('sha256').update(parameters.get('code_verifier') ?? '').digest('base64url')) { json({ error: 'invalid_grant' }, 400); return; }
      const now = Math.floor(Date.now() / 1000);
      const payload = { iss: issuer, aud: 'test-client', sub: transaction.subject, nonce: transaction.nonce, iat: now, exp: now + 300, email: `${transaction.subject}@example.test`, email_verified: true, name: transaction.subject, ...controls.claims };
      const content = `${Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'test-key' })).toString('base64url')}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}`;
      const token = `${content}.${sign('RSA-SHA256', Buffer.from(content), privateKey).toString('base64url')}`;
      json({ id_token: token });
    } else { response.writeHead(404).end(); }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { issuer, controls, close: () => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())) };
}
