import {
  Hocuspocus,
  onConnectPayload,
  onDisconnectPayload,
  onLoadDocumentPayload,
  onRequestPayload,
  onStoreDocumentPayload,
} from '@hocuspocus/server';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { resolve } from 'node:path';
import * as Y from 'yjs';
import { recordHistorySnapshot, listHistory, getHistoryUpdate } from './history';
import { DocumentPersistence, FileDocumentPersistence } from './persistence';
import { restoreEditorContent } from './restore';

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

export const metrics: ServerMetrics = {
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

export function resetMetrics(): void {
  Object.assign(metrics, {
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
  });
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

function replyJson(response: ServerResponse, body: unknown): never {
  response.writeHead(200, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body));
  // Hocuspocus uses a falsy rejection to skip its default HTTP response.
  throw undefined;
}

/** Create a Hocuspocus instance with transport-level counters attached to every WebSocket. */
export function createServer(options: { port?: number; address?: string; quiet?: boolean; stopOnSignals?: boolean; persistence?: DocumentPersistence } = {}): Hocuspocus {
  const persistence = options.persistence ?? new FileDocumentPersistence(
    resolve(process.env.CRDT_DATA_DIR ?? 'data'),
  );
  const server = new Hocuspocus({
    port: options.port ?? 1234,
    address: options.address ?? '0.0.0.0',
    quiet: options.quiet ?? false,
    stopOnSignals: options.stopOnSignals ?? true,

    async onConnect(_data: onConnectPayload) {
      metrics.totalConnections += 1;
      metrics.activeConnections += 1;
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
      metrics.documentsLoaded += 1;
      const stored = await persistence.load(data.documentName);
      if (stored) Y.applyUpdate(data.document, stored);
      return data.document;
    },

    async onStoreDocument(data: onStoreDocumentPayload) {
      metrics.documentsStored += 1;
      const state = Y.encodeStateAsUpdate(data.document);
      await persistence.store(data.documentName, state);
      metrics.persistenceBytesWritten += state.byteLength;
      recordHistorySnapshot(data.documentName, state);
    },

    async onRequest(data: onRequestPayload) {
      const { request, response, instance } = data;
      const url = new URL(request.url ?? '/', 'http://localhost');

      if (url.pathname === '/api/metrics' && request.method === 'GET') {
        replyJson(response, metrics);
      }

      if (url.pathname === '/api/history' && request.method === 'GET') {
        const docName = url.searchParams.get('doc') || 'default-doc';
        replyJson(response, listHistory(docName));
      }

      if (url.pathname === '/api/history/restore' && request.method === 'POST') {
        const body = await readJsonBody(request);
        const docName = typeof body.docName === 'string' ? body.docName : 'default-doc';
        const id = typeof body.id === 'string' ? body.id : '';
        const update = getHistoryUpdate(docName, id);
        const serverDoc = instance.documents.get(docName);
        const applied = Boolean(update && serverDoc);
        if (update && serverDoc) {
          recordHistorySnapshot(docName, Y.encodeStateAsUpdate(serverDoc));
          restoreEditorContent(serverDoc, update);
          const currentState = Y.encodeStateAsUpdate(serverDoc);
          await persistence.store(docName, currentState);
          metrics.persistenceBytesWritten += currentState.byteLength;
        }
        replyJson(response, { ok: true, applied });
      }
    },
  });

  return server;
}

