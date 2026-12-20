import { createServer } from './bootstrap/createServer';
import { readSecurityEnvironment } from './presentation/security/requestSecurity';

const { server, metrics } = createServer({
  port: Number(process.env.CRDT_PORT ?? 1234),
  address: process.env.CRDT_ADDRESS ?? '127.0.0.1',
  security: readSecurityEnvironment(),
  authentication: !(process.env.NODE_ENV === 'testing' && process.env.CRDT_TEST_LEGACY === 'true'),
});

const metricsTimer = setInterval(() => {
  const uptime = Math.round((Date.now() - metrics.startTime) / 1000);
  console.log(
    `[METRICS] Uptime: ${uptime}s | Active: ${metrics.activeConnections} | ` +
      `Messages: ${metrics.totalMessages} | Bytes in/out: ${metrics.totalBytesIn}/${metrics.totalBytesOut}`,
  );
}, 30000);

const stopMetrics = () => clearInterval(metricsTimer);
process.once('SIGINT', stopMetrics);
process.once('SIGTERM', stopMetrics);
process.once('SIGQUIT', stopMetrics);

server.listen(null, null, { maxPayload: 1024 * 1024, perMessageDeflate: false }).then(() => {
  console.log(`Hocuspocus server running on ${server.webSocketURL}`);
  console.log('Transport metrics logging every 30 seconds');
});

export { metrics, server };
