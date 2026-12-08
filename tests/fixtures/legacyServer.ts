import { createServer } from '../../server/src/createServer';

// Existing CRDT regression suites exercise the transport independently of authentication.
const { server } = createServer({
  auth: { required: false },
  port: Number(process.env.CRDT_PORT ?? 1234),
  address: process.env.CRDT_ADDRESS ?? '127.0.0.1',
});
await server.listen();
console.log(`Hocuspocus server running on ${server.webSocketURL}`);
