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
import { FileHistoryStore, HistoryMetadataError } from './history';
import { DocumentPersistence, FileDocumentPersistence } from './persistence';
import { RestoreConflict, RestoreWriteError, VersionHistoryService } from './versionHistory';
import { CURRENT_CONTRACT, CollaborationContract, CompatibilityError, readContract, readContractParameters, requireContract, RestoreGenerationError } from '../../shared/compatibility';
import { DocumentContracts } from './documentContracts';
import { HistoryComparisonError } from './historyComparison';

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
    const chunks: Buffer[] = [];
    let size = 0;
    request.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size <= 65536) chunks.push(chunk);
    });
    request.on('error', reject);
    request.on('end', () => {
      try {
        const data = size <= 65536 ? Buffer.concat(chunks).toString('utf8') : '';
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
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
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
    requireContract(contract, CURRENT_CONTRACT);
    requireContract(contract, contracts.get(name));
  };
  const versions = new VersionHistoryService(persistence, new FileHistoryStore(resolve(dataDirectory, 'history')), (name) => contracts.get(name), (name, phase) => {
    server.documents.get(name)?.getConnections().forEach((connection) => {
      connection.readOnly = phase !== 'finish';
      if (phase === 'commit') connection.close(new RestoreGenerationError('document-restored'));
    });
  });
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
      const currentGeneration = await versions.generation(data.documentName);
      const parameter = data.requestParameters.get('restoreGeneration');
      const restoreGeneration = parameter === 'new' ? currentGeneration
        : parameter !== null && /^(0|[1-9]\d*)$/.test(parameter) && Number.isSafeInteger(Number(parameter)) ? Number(parameter) : -1;
      versions.requireGeneration(data.documentName, restoreGeneration);
      metrics.totalConnections += 1;
      metrics.activeConnections += 1;
      const userId = data.requestParameters.get('userId');
      return { userId: userId && userId.length <= 100 ? userId : undefined, contract, restoreGeneration };
    },

    async beforeHandleMessage({ context, documentName }) {
      await versions.ready(documentName);
      validateContract(context.contract, documentName);
      versions.requireGeneration(documentName, context.restoreGeneration);
    },

    async connected({ connectionInstance: connection, documentName, context }) {
      const send = connection.send.bind(connection);
      connection.send = (message: Uint8Array) => {
        if (versions.isRestoring(documentName)) return;
        try {
          validateContract(context.contract, documentName);
          versions.requireGeneration(documentName, context.restoreGeneration);
        } catch (error) {
          connection.readOnly = true;
          connection.close(error instanceof CompatibilityError || error instanceof RestoreGenerationError ? error : new CompatibilityError('contract-unavailable'));
          return;
        }
        send(message);
      };
      connection.sendStateless(JSON.stringify({ type: 'compatibility', contract: contracts.get(documentName), restoreGeneration: context.restoreGeneration }));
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
        replyJson(response, await versions.preview(docName, id, instance.documents.get(docName)));
      }

      if (url.pathname === '/api/history/metadata' && request.method === 'POST') {
        let result: Awaited<ReturnType<VersionHistoryService['updateMetadata']>>;
        try {
          const body = await readJsonBody(request);
          if (typeof body.docName !== 'string' || !body.docName || typeof body.id !== 'string' || !body.id) {
            throw new HistoryMetadataError('invalid-metadata');
          }
          result = await versions.updateMetadata(body.docName, body.id, body);
        } catch (error) {
          if (error instanceof HistoryMetadataError) replyJson(response, { applied: false, error: error.reason }, error.status);
          replyJson(response, { applied: false, error: 'metadata-save-failed' }, 503);
        }
        replyJson(response, { applied: true, ...result });
      }

      if ((url.pathname === '/api/history/compare' || url.pathname === '/api/history/revision') && request.method === 'GET') {
        const docName = url.searchParams.get('doc') || 'default-doc';
        let result: unknown;
        try {
          const getDocument = () => {
            const document = instance.documents.get(docName);
            // Hocuspocus registers documents before their persisted state has loaded.
            return document?.isLoading ? undefined : document;
          };
          result = url.pathname.endsWith('/revision')
            ? await versions.revision(docName, getDocument)
            : await versions.compare(docName, url.searchParams.get('from') || '', url.searchParams.get('to') || '', getDocument);
        } catch (error) {
          if (error instanceof HistoryComparisonError) replyJson(response, { error: error.reason }, error.status);
          if (error instanceof CompatibilityError) replyJson(response, { error: error.reason }, 409);
          replyJson(response, { error: 'comparison-unavailable' }, 503);
        }
        replyJson(response, result);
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
          if (typeof body.precondition !== 'string' || !body.precondition) throw new RestoreConflict('missing-or-invalid-precondition');
          const direct = await instance.openDirectConnection(docName);
          let failed = false;
          try { bytes = await versions.restore(docName, id, direct.document!, userId, contract, body.precondition); }
          catch (error) { failed = true; throw error; }
          finally {
            try { await direct.disconnect(); }
            catch { if (!failed) throw new RestoreWriteError(bytes !== undefined); }
          }
        } catch (error) {
          if (error instanceof RestoreConflict) replyJson(response, { ok: false, applied: false, error: error.reason }, 409);
          if (error instanceof RestoreWriteError) replyJson(response, { ok: false, applied: error.applied, error: error.message }, 503);
          if (error instanceof CompatibilityError) replyJson(response, { ok: false, error: error.reason }, 409);
          replyJson(response, { ok: false, applied: bytes !== undefined, error: bytes !== undefined ? 'restore-applied-history-unavailable' : 'restore-save-failed' }, 503);
        }
        if (bytes !== undefined) metrics.persistenceBytesWritten += bytes;
        replyJson(response, { ok: true, applied: bytes !== undefined });
      }
    },
  });

  return { server, metrics, contracts };
}

