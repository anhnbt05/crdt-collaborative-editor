import {
  Hocuspocus,
  onChangePayload,
  onConnectPayload,
  onDisconnectPayload,
  onLoadDocumentPayload,
  onRequestPayload,
  onStoreDocumentPayload,
} from '@hocuspocus/server';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { resolve } from 'node:path';
import { FileHistoryStore } from './history';
import { DocumentPersistence, FileDocumentPersistence } from './persistence';
import { VersionHistoryService } from './versionHistory';
import { BASELINE_CONTRACT, CollaborationContract, CompatibilityError, readContract, readContractParameters, requireContract } from '../../shared/compatibility';
import { DocumentContracts } from './documentContracts';

export interface ServerMetrics {
  totalConnections: number;
  activeConnections: number;
  totalMessages: number;
  messagesIn: number;
  messagesOut: number;
  totalBytesIn: number;
  totalBytesOut: number;
  persistenceBytesWritten: number;
  documentsLoaded: number;
  documentsStored: number;
  startTime: number;
}

function createMetrics(): ServerMetrics {
  return {
    totalConnections: 0,
    activeConnections: 0,
    totalMessages: 0,
    messagesIn: 0,
    messagesOut: 0,
    totalBytesIn: 0,
    totalBytesOut: 0,
    persistenceBytesWritten: 0,
    documentsLoaded: 0,
    documentsStored: 0,
    startTime: Date.now(),
  };
}

function readJsonBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let data = '';
    request.on('data', (chunk: Buffer) => { data += chunk.toString(); });
    request.on('error', reject);
    request.on('end', () => {
      try {
        const body: unknown = data ? JSON.parse(data) : {};
        resolve(body !== null && typeof body === 'object' && !Array.isArray(body) ? body as Record<string, unknown> : {});
      } catch {
        resolve({});
      }
    });
  });
}

function byteLength(message: unknown): number {
  if (typeof message === 'string') return Buffer.byteLength(message);
  if (message instanceof Uint8Array) return message.byteLength;
  if (Buffer.isBuffer(message)) return message.byteLength;
  return 0;
}

function replyJson(response: ServerResponse, body: unknown, status = 200): never {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body));
  // Hocuspocus uses a falsy rejection to skip its default HTTP response.
  throw undefined;
}

export interface ServerRuntime {
  server: Hocuspocus;
  metrics: ServerMetrics;
  contracts: DocumentContracts;
}

export interface CreateServerOptions {
  port?: number;
  address?: string;
  quiet?: boolean;
  stopOnSignals?: boolean;
  persistence?: DocumentPersistence;
  dataDirectory?: string;
}

/** Create a Hocuspocus instance with transport-level counters attached to every WebSocket. */
export function createServer(options: CreateServerOptions = {}): ServerRuntime {
  const metrics = createMetrics();
  const dataDirectory = resolve(options.dataDirectory ?? process.env.CRDT_DATA_DIR ?? 'data');
  const persistence = options.persistence ?? new FileDocumentPersistence(dataDirectory);
  const contracts = new DocumentContracts(dataDirectory);
  const validateContract = (contract: CollaborationContract | null, name: string) => {
    requireContract(contract, BASELINE_CONTRACT);
    requireContract(contract, contracts.get(name));
  };
  const versions = new VersionHistoryService(persistence, new FileHistoryStore(resolve(dataDirectory, 'history')), (name) => contracts.get(name));
  const server = new Hocuspocus({
    port: options.port ?? 1234,
    address: options.address ?? '127.0.0.1',
    quiet: options.quiet ?? false,
    stopOnSignals: options.stopOnSignals ?? true,
    debounce: 2500,
    maxDebounce: 30000,

    async onConnect(data: onConnectPayload) {
      const contract = readContractParameters(data.requestParameters);
      validateContract(contract, data.documentName);
      metrics.totalConnections += 1;
      metrics.activeConnections += 1;
      const userId = data.requestParameters.get('userId');
      return { userId: userId && userId.length <= 100 ? userId : undefined, contract };
    },

    async beforeHandleMessage({ context, documentName }) {
      validateContract(context.contract, documentName);
    },

    async connected({ connectionInstance: connection, documentName, context }) {
      const send = connection.send.bind(connection);
      connection.send = (message: Uint8Array) => {
        try {
          validateContract(context.contract, documentName);
        } catch (error) {
          connection.close(error instanceof CompatibilityError ? error : new CompatibilityError('contract-unavailable'));
          return;
        }
        send(message);
      };
      connection.sendStateless(JSON.stringify({ type: 'compatibility', contract: contracts.get(documentName) }));
    },

    async onListen({ instance }) {
      instance.server?.webSocketServer.on('connection', (socket: {
        on: (event: string, listener: (message: Uint8Array) => void) => void;
        send: (message: unknown, ...args: any[]) => void;
      }) => {
        socket.on('message', (message: Uint8Array) => {
          metrics.messagesIn += 1;
          metrics.totalMessages += 1;
          metrics.totalBytesIn += byteLength(message);
        });
        const send = socket.send.bind(socket);
        socket.send = ((message: Parameters<typeof socket.send>[0], ...args: any[]) => {
          metrics.messagesOut += 1;
          metrics.totalMessages += 1;
          metrics.totalBytesOut += byteLength(message);
          return (send as (...args: any[]) => void)(message, ...args);
        }) as typeof socket.send;
      });
    },

    async onDisconnect(_data: onDisconnectPayload) {
      metrics.activeConnections = Math.max(0, metrics.activeConnections - 1);
    },

    async onLoadDocument(data: onLoadDocumentPayload) {
      await versions.load(data.documentName, data.document);
      metrics.documentsLoaded += 1;
      return data.document;
    },

    async onChange(data: onChangePayload) {
      versions.observe(data.documentName, data.document, data.context?.userId);
    },

    async onStoreDocument(data: onStoreDocumentPayload) {
      const bytes = await versions.save(data.documentName, data.document);
      metrics.documentsStored += 1;
      metrics.persistenceBytesWritten += bytes;
    },

    async onRequest(data: onRequestPayload) {
      const { request, response, instance } = data;
      const url = new URL(request.url ?? '/', 'http://localhost');

      if (url.pathname === '/api/metrics' && request.method === 'GET') {
        replyJson(response, metrics);
      }

      if (url.pathname === '/api/history' && request.method === 'GET') {
        const docName = url.searchParams.get('doc') || 'default-doc';
        replyJson(response, await versions.list(docName, instance.documents.get(docName)));
      }

      if (url.pathname === '/api/history/preview' && request.method === 'GET') {
        const docName = url.searchParams.get('doc') || 'default-doc';
        const id = url.searchParams.get('id') || '';
        replyJson(response, await versions.preview(docName, id));
      }

      if (url.pathname === '/api/history/restore' && request.method === 'POST') {
        const body = await readJsonBody(request);
        const docName = typeof body.docName === 'string' ? body.docName : 'default-doc';
        const id = typeof body.id === 'string' ? body.id : '';
        const userId = typeof body.userId === 'string' && body.userId.length <= 100 ? body.userId : '';
        let bytes: number | undefined;
        try {
          const contract = readContract(body.contract);
          validateContract(contract, docName);
          bytes = await versions.restore(docName, id, instance.documents.get(docName), userId, contract);
        } catch (error) {
          if (error instanceof CompatibilityError) replyJson(response, { ok: false, error: error.reason }, 409);
          throw error;
        }
        if (bytes !== undefined) metrics.persistenceBytesWritten += bytes;
        replyJson(response, { ok: true, applied: bytes !== undefined });
      }
    },
  });

  return { server, metrics, contracts };
}

