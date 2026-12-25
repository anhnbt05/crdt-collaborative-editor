import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { waitForUpstream } from '../../infra/nginx/wait-upstream.mjs';

async function fixture(handler) {
  const server = createServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    url: `http://127.0.0.1:${server.address().port}/`,
    close: () => new Promise((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
      server.closeAllConnections();
    }),
  };
}

test('proxy fixture waits for readiness beyond the previous three-second startup window', { timeout: 20_000 }, async () => {
  let readyAt;
  let pending = 0;
  let healthy = 0;
  const server = await fixture((_request, response) => {
    readyAt ??= Date.now() + 3500;
    if (Date.now() < readyAt) {
      pending++;
      response.writeHead(503).end('Starting');
    } else {
      healthy++;
      response.writeHead(200).end('Ready');
    }
  });
  try {
    await waitForUpstream(server.url, process.pid, { timeoutMs: 15_000 });
    assert.ok(pending > 0);
    assert.equal(healthy, 1);
  } finally {
    await server.close();
  }
});

test('proxy fixture fails instead of proceeding when an upstream never becomes healthy', { timeout: 5000 }, async () => {
  const server = await fixture((_request, response) => response.writeHead(503).end('Starting'));
  try {
    await assert.rejects(waitForUpstream(server.url, process.pid, { timeoutMs: 300 }), /Timed out waiting/);
  } finally {
    await server.close();
  }
});

test('proxy fixture reports a terminated upstream before testing any proxy routes', { timeout: 10_000 }, async () => {
  const child = spawn(process.execPath, ['-e', 'process.exit(0)'], { stdio: 'ignore' });
  await once(child, 'exit');
  await assert.rejects(waitForUpstream('http://127.0.0.1:1/', child.pid), /upstream exited/);
});
