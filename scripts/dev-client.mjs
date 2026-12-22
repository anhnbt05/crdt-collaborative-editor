import { createServer } from 'vite';

// A managed Vite process closes its sockets/watchers even if its parent disappears.
const server = await createServer({
  server: { port: Number(process.env.CRDT_CLIENT_PORT || 5173), strictPort: true },
});
let stopping;
function stop() {
  if (!stopping)
    stopping = server.close().finally(() => {
      if (process.connected) process.disconnect();
    });
  return stopping;
}
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => void stop());
process.on('message', (message) => {
  if (message?.type === 'syncwrite:dev-stop') void stop();
});
process.once('disconnect', () => void stop());
if (!process.connected) await stop();
else {
  await server.listen();
  server.printUrls();
}
