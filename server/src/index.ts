import { createServer } from './bootstrap/createServer';
import { createApplication } from './bootstrap/createApplication';
import { loadLocalEnvironment } from './bootstrap/environment';
import { readSecurityEnvironment } from './presentation/security/requestSecurity';

const legacyFixture = process.env.NODE_ENV === 'testing' && process.env.CRDT_TEST_LEGACY === 'true';
if (!legacyFixture) loadLocalEnvironment();
const options = {
  port: Number(process.env.CRDT_PORT ?? 1234),
  address: process.env.CRDT_ADDRESS ?? '127.0.0.1',
  security: readSecurityEnvironment(),
  authentication: !legacyFixture,
  stopOnSignals: false,
};
if (!legacyFixture) console.log('[startup] Checking PostgreSQL and authentication configuration…');
const { server, metrics } = legacyFixture
  ? createServer(options)
  : await createApplication(options).catch(() => {
      console.error(
        'Server startup failed. Check database migrations and server environment configuration privately.',
      );
      process.exit(1);
    });

let metricsTimer: ReturnType<typeof setInterval> | undefined;
let stopping: Promise<void> | undefined;
function shutdown(code = 0) {
  if (!stopping)
    stopping = (async () => {
      clearInterval(metricsTimer);
      try {
        await server.destroy();
      } catch {
        console.error('[shutdown] Resource cleanup failed.');
        code = 1;
      }
      process.exitCode = code;
      if (process.connected) process.disconnect();
    })();
  return stopping;
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGQUIT'] as const)
  process.once(signal, () => void shutdown());
if (process.env.CRDT_DEV_MANAGED === 'true') {
  process.on('message', (message) => {
    if (
      message &&
      typeof message === 'object' &&
      'type' in message &&
      message.type === 'syncwrite:dev-stop'
    )
      void shutdown();
  });
  process.once('disconnect', () => void shutdown());
  if (!process.connected) await shutdown();
}
if (!stopping)
  try {
    await new Promise<void>((resolve, reject) => {
      const listening = server.listen(null, null, {
        maxPayload: 1024 * 1024,
        perMessageDeflate: false,
      });
      server.server!.httpServer.once('error', reject);
      void listening.then(() => {
        server.server!.httpServer.off('error', reject);
        resolve();
      }, reject);
    });
    server.server!.httpServer.on('error', () => {
      console.error('[server] HTTP listener failed.');
      void shutdown(1);
    });
    metricsTimer = setInterval(() => {
      const uptime = Math.round((Date.now() - metrics.startTime) / 1000);
      console.log(
        `[METRICS] Uptime: ${uptime}s | Active: ${metrics.activeConnections} | Messages: ${metrics.totalMessages} | Bytes in/out: ${metrics.totalBytesIn}/${metrics.totalBytesOut}`,
      );
    }, 30000);
    console.log(`Hocuspocus server running on ${server.webSocketURL}`);
    console.log('Transport metrics logging every 30 seconds');
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'EADDRINUSE')
      console.error(
        `[startup] Port ${options.port} is already in use. Run pnpm dev:stop for this workspace or stop the service using that port.`,
      );
    else
      console.error('[startup] The HTTP server could not start. Check its bind address and port.');
    await shutdown(1);
  }

export { metrics, server };
