import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider';
import WebSocket from 'ws';
import * as Y from 'yjs';
import { CURRENT_CONTRACT, contractParameters } from '../../shared/compatibility';
import { normalizedRichDocument, seedRichDocument } from './crdt-structure';
import { closeProviders, waitForDocsConverged, waitForSynced } from './benchmarks/runtime';
import { connectDatabase } from '../../server/src/infrastructure/database/connection';
import { hashNewPassword } from '../../server/src/infrastructure/security/passwordCompatibility';

const image = process.argv[2];
assert.ok(image, 'Usage: tsx src/container-smoke.ts IMAGE');
assert.ok(process.env.TEST_DATABASE_URL, 'Container tests require the isolated SQL test database');
const testIdentity = randomUUID();
const testEmail = `container-${testIdentity}@syncwrite.invalid`;
const testPassword = `synthetic-container-${randomUUID()}`;
const adminUsername = `admin_${randomUUID().slice(0, 8)}`;
const adminPassword = `synthetic-admin-${randomUUID()}`;
const { pool: testDatabase } = connectDatabase(process.env.TEST_DATABASE_URL);
const containerDatabaseUrl = new URL(process.env.TEST_DATABASE_URL);
if (['127.0.0.1', 'localhost'].includes(containerDatabaseUrl.hostname))
  containerDatabaseUrl.hostname = 'host.docker.internal';
const expectedNodeMajor = readFileSync(new URL('../../.nvmrc', import.meta.url), 'utf8')
  .trim()
  .replace(/^v/, '')
  .split('.')[0];
const docker = (...args: string[]) =>
  execFileSync('docker', args, { encoding: 'utf8', timeout: 90_000 }).trim();
const name = `syncwrite-smoke-${randomUUID()}`;
const volume = `${name}-data`;
let environmentDirectory: string | undefined;
const providers: HocuspocusProvider[] = [];
const sockets: HocuspocusProviderWebsocket[] = [];
const documents: Y.Doc[] = [];
const manifest = JSON.parse(
  docker(
    'run',
    '--rm',
    '--network',
    'none',
    '--read-only',
    '--entrypoint',
    'node',
    image,
    '-e',
    "process.stdout.write(require('node:fs').readFileSync('/app/client/dist/release.json','utf8'))",
  ),
);
assert.equal(manifest.development, false);
assert.equal(new URL(manifest.siteUrl).protocol, 'https:');
if (process.env.APP_BUILD_ID) assert.equal(manifest.buildId, process.env.APP_BUILD_ID);

let cookie = '';
let documentId = '';
class OriginWebSocket extends WebSocket {
  constructor(url: string) {
    super(url, { origin: manifest.siteUrl, headers: { Cookie: cookie } });
  }
}
let origin: string;
const request = async (path: string, headers?: Record<string, string>) => {
  const controller = new AbortController();
  // A referenced timer also keeps Node's standalone smoke process alive during a pending connection.
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    return await fetch(`${origin}${path}`, {
      headers: { Cookie: cookie, ...headers },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
};
const waitForHealth = async () => {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (
      await request('/healthz')
        .then((response) => response.ok)
        .catch(() => false)
    )
      return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Container did not become healthy: ${docker('logs', name)}`);
};
const connect = async () => {
  const document = new Y.Doc();
  documents.push(document);
  const socket = new HocuspocusProviderWebsocket({
    url: `${origin.replace('http:', 'ws:')}/collaboration`,
    WebSocketPolyfill: OriginWebSocket,
    quiet: true,
    parameters: {
      ...contractParameters(CURRENT_CONTRACT),
      restoreGeneration: 'new',
    },
  });
  sockets.push(socket);
  const provider = new HocuspocusProvider({
    websocketProvider: socket,
    name: documentId,
    document,
    token: 'cookie-session',
    broadcast: false,
    preserveConnection: false,
    quiet: true,
  });
  providers.push(provider);
  await waitForSynced(provider, 20_000);
  return document;
};
const disconnect = async () => {
  await closeProviders(providers.splice(0));
  sockets.splice(0).forEach((socket) => socket.destroy());
};

try {
  environmentDirectory = await mkdtemp(join(tmpdir(), 'syncwrite-container-env-'));
  const environmentFile = join(environmentDirectory, 'server.env');
  await writeFile(
    environmentFile,
    [
      `DATABASE_URL=${containerDatabaseUrl}`,
      `BETTER_AUTH_URL=${manifest.siteUrl}`,
      `BETTER_AUTH_SECRET=synthetic-container-${randomUUID()}-${randomUUID()}`,
      '',
    ].join('\n'),
    { mode: 0o600 },
  );
  const provisionFile = join(environmentDirectory, 'provision.env');
  await writeFile(
    provisionFile,
    `DATABASE_DIRECT_URL=${containerDatabaseUrl}\nSYNCWRITE_ADMIN_PASSWORD=${adminPassword}\n`,
    { mode: 0o600 },
  );
  const provisioned = JSON.parse(
    docker(
      'run',
      '--rm',
      '--read-only',
      '--cap-drop',
      'ALL',
      '--env-file',
      provisionFile,
      '--add-host',
      'host.docker.internal:host-gateway',
      '--entrypoint',
      'node',
      image,
      'server/dist/provision-admin.mjs',
      adminUsername,
    ),
  );
  assert.equal(provisioned.created, true);
  assert.equal(provisioned.username, adminUsername);
  await testDatabase.query(
    'insert into syncwrite.users(id,name,email,email_verified) values ($1,$2,$3,true)',
    [testIdentity, 'Smoke test', testEmail],
  );
  await testDatabase.query(
    'insert into syncwrite.accounts(id,account_id,provider_id,user_id,password) values ($1,$2,$3,$2,$4)',
    [randomUUID(), testIdentity, 'credential', await hashNewPassword(testPassword)],
  );
  docker('volume', 'create', volume);
  docker(
    'run',
    '--detach',
    '--name',
    name,
    '--init',
    '--read-only',
    '--cap-drop',
    'ALL',
    '--security-opt',
    'no-new-privileges',
    '--pids-limit',
    '128',
    '--memory',
    '512m',
    '--memory-swap',
    '512m',
    '--tmpfs',
    '/tmp:rw,nosuid,nodev,noexec,size=16777216',
    '--publish',
    '127.0.0.1::1234',
    '--mount',
    `type=volume,source=${volume},target=/var/lib/syncwrite`,
    '--add-host',
    'host.docker.internal:host-gateway',
    '--env-file',
    environmentFile,
    '--env',
    'CRDT_PUBLIC_DEMO=true',
    '--env',
    `CRDT_ALLOWED_ORIGINS=${manifest.siteUrl}`,
    image,
  );
  const inspection = JSON.parse(docker('inspect', name))[0];
  assert.equal(inspection.Config.User, '10001:10001');
  assert.equal(inspection.HostConfig.ReadonlyRootfs, true);
  assert.equal(inspection.HostConfig.Memory, 512 * 1024 * 1024);
  assert.deepEqual(inspection.HostConfig.CapDrop, ['ALL']);
  const port = inspection.NetworkSettings.Ports['1234/tcp'][0];
  assert.equal(port.HostIp, '127.0.0.1');
  origin = `http://127.0.0.1:${port.HostPort}`;
  await waitForHealth();
  assert.equal((await request('/api/readiness')).status, 200);
  assert.equal((await request('/api/admin/documents')).status, 401);
  const administratorLogin = await fetch(`${origin}/api/auth/sign-in/username`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: manifest.siteUrl },
    body: JSON.stringify({ username: adminUsername, password: adminPassword }),
  });
  assert.equal(administratorLogin.status, 200);
  const administratorCookie = administratorLogin.headers
    .getSetCookie()
    .map((value) => value.split(';')[0])
    .join('; ');
  assert.equal((await request('/api/admin/users', { Cookie: administratorCookie })).status, 200);
  assert.equal(
    (
      await fetch(`${origin}/api/auth/sign-out`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: manifest.siteUrl,
          Cookie: administratorCookie,
        },
        body: '{}',
      })
    ).status,
    200,
  );
  assert.equal((await request('/api/admin/users', { Cookie: administratorCookie })).status, 401);
  assert.equal(docker('exec', name, 'node', '-p', 'process.getuid()'), '10001');
  assert.equal(
    docker('exec', name, 'node', '-p', 'process.versions.node.split(".")[0]'),
    expectedNodeMajor,
    'Container Node major must match .nvmrc; review runtime upgrades together.',
  );
  assert.equal((await request('/api/metrics')).status, 404);
  assert.equal(
    (await request('/api/history', { Origin: 'https://untrusted.invalid' })).status,
    403,
  );
  const registration = await fetch(`${origin}/api/auth/sign-in/email`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: manifest.siteUrl },
    body: JSON.stringify({ email: testEmail, password: testPassword }),
  });
  assert.equal(registration.status, 200);
  cookie = registration.headers.get('set-cookie')!.split(';')[0];
  assert.equal((await request('/api/admin/users')).status, 403);
  const created = await fetch(`${origin}/api/documents`, {
    method: 'POST',
    headers: { Cookie: cookie },
  });
  assert.equal(created.status, 201);
  documentId = (await created.json()).docName;
  const first = await connect(),
    second = await connect();
  seedRichDocument(first, [
    { text: 'Container persistence and convergence', marks: { bold: true } },
  ]);
  const expected = normalizedRichDocument(first);
  await waitForDocsConverged([first, second], expected);
  const deadline = Date.now() + 20_000;
  while ((await (await request(`/api/history?doc=${documentId}`)).json()).length === 0) {
    assert.ok(Date.now() < deadline, 'Container history was not persisted');
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  await disconnect();
  docker('restart', '--time', '30', name);
  // Docker can allocate a different host port when an ephemeral publication restarts.
  const restarted = JSON.parse(docker('inspect', name))[0];
  origin = `http://127.0.0.1:${restarted.NetworkSettings.Ports['1234/tcp'][0].HostPort}`;
  await waitForHealth();
  assert.equal(normalizedRichDocument(await connect()), expected);
  assert.ok((await (await request(`/api/history?doc=${documentId}`)).json()).length > 0);
  console.log(
    'Container passed: supported Node major, non-root/read-only/capability/memory/loopback controls, production Origin guards, bundled administrator provisioning, username login/session authorization, two-client convergence, persistent history and restart.',
  );
} finally {
  await disconnect();
  documents.forEach((document) => document.destroy());
  // Only resources created with the random test identifier are removed.
  try {
    docker('rm', '--force', name);
  } catch {
    /* Container may not have been created. */
  }
  try {
    docker('volume', 'rm', volume);
  } catch {
    /* Preserve the primary failure. */
  }
  try {
    await testDatabase.query('delete from syncwrite.documents where owner_id = $1', [testIdentity]);
    await testDatabase.query('delete from syncwrite.users where id = $1', [testIdentity]);
    await testDatabase.query('delete from syncwrite.users where username = $1', [adminUsername]);
  } finally {
    await testDatabase.end();
    if (environmentDirectory) {
      if (!resolve(environmentDirectory).startsWith(resolve(tmpdir()) + sep))
        throw new Error('Unsafe environment cleanup target');
      await rm(environmentDirectory, { recursive: true, force: true });
    }
  }
}
process.exit(0);
