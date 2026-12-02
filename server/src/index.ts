import { createServer } from './createServer';

const { server, metrics } = createServer({
  port: Number(process.env.CRDT_PORT ?? 1234),
  address: process.env.CRDT_ADDRESS ?? '127.0.0.1',
});

const metricsTimer = setInterval(() => {
  const uptime = Math.round((Date.now() - metrics.startTime) / 1000);
  console.log(
    `[METRICS] Uptime: ${uptime}s | Active: ${metrics.activeConnections} | `
    + `Messages: ${metrics.totalMessages} | Bytes in/out: ${metrics.totalBytesIn}/${metrics.totalBytesOut}`,
  );
}, 30000);

const stopMetrics = () => clearInterval(metricsTimer);
process.once('SIGINT', stopMetrics);
process.once('SIGTERM', stopMetrics);
process.once('SIGQUIT', stopMetrics);

server.listen().then(() => {
  console.log(`Hocuspocus server running on ${server.webSocketURL}`);
  console.log('Transport metrics logging every 30 seconds');
});

export { metrics, server };
