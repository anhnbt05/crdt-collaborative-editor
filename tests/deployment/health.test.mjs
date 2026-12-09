import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { test } from 'node:test';

const run = promisify(execFile);
const helper = fileURLToPath(new URL('../../infra/linux/lib/container.sh', import.meta.url));

test('readiness survives a connection reset and HTTP 503 before the service becomes healthy', {
  skip: process.platform === 'win32',
  timeout: 15_000,
}, async () => {
  let requests = 0;
  const server = createServer((request, response) => {
    requests += 1;
    if (requests === 1) {
      request.socket.destroy();
    } else if (requests === 2) {
      response.writeHead(503).end('Starting');
    } else {
      response.writeHead(200).end('{"status":"ok"}');
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const url = `http://127.0.0.1:${server.address().port}/healthz`;
    const { stdout } = await run('bash', ['-c', 'source "$1"; wait_for_health "$2"', 'health-test', helper, url], {
      timeout: 12_000,
    });
    assert.equal(stdout, '{"status":"ok"}');
    assert.equal(requests, 3);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
