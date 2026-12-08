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
import { AuthError, AuthService, readCookie, type AuthOptions, type SessionContext, type VerifiedIdentity } from './auth';
import { DocumentAccessError, FileDocumentAccessStore, principalKey, type DocumentAction } from './documentAccess';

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

function replyJson(response: ServerResponse, body: unknown, status = 200, cookies?: string[]): never {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...(cookies ? { 'Set-Cookie': cookies } : {}) });
  response.end(JSON.stringify(body));
  // Hocuspocus uses a falsy rejection to skip its default HTTP response.
  throw undefined;
}

function redirect(response: ServerResponse, location: string, cookies: string[] = []): never {
  response.writeHead(302, { Location: location, 'Cache-Control': 'no-store', 'Set-Cookie': cookies });
  response.end();
  throw undefined;
}

class WebSocketAccessError extends Error {
  readonly code: number;

  constructor(reason: string, code = 4403) {
    super(reason);
    this.code = code;
  }
}

export interface ServerRuntime {
  server: Hocuspocus;
  metrics: ServerMetrics;
  contracts: DocumentContracts;
  auth: AuthService;
  access: FileDocumentAccessStore;
}

export interface CreateServerOptions {
  port?: number;
  address?: string;
  quiet?: boolean;
  stopOnSignals?: boolean;
  persistence?: DocumentPersistence;
  dataDirectory?: string;
  auth?: AuthOptions;
  access?: FileDocumentAccessStore;
}

/** Create a Hocuspocus instance with transport-level counters attached to every WebSocket. */
export function createServer(options: CreateServerOptions = {}): ServerRuntime {
  const metrics = createMetrics();
  const dataDirectory = resolve(options.dataDirectory ?? process.env.CRDT_DATA_DIR ?? 'data');
  const persistence = options.persistence ?? new FileDocumentPersistence(dataDirectory);
  const contracts = new DocumentContracts(dataDirectory);
  const auth = new AuthService(options.auth ?? {
    issuer: process.env.CRDT_OIDC_ISSUER,
    clientId: process.env.CRDT_OIDC_CLIENT_ID,
    clientSecret: process.env.CRDT_OIDC_CLIENT_SECRET,
    redirectUri: process.env.CRDT_OIDC_REDIRECT_URI,
    required: true,
  });
  const access = options.access ?? new FileDocumentAccessStore(dataDirectory);
  const identityForContext = (context: any): VerifiedIdentity | null => context?.identity ?? null;
  const authorizeRequest = async (request: IncomingMessage, docName: string, action: DocumentAction): Promise<SessionContext | null> => {
    const session = await auth.resolve(request);
    if (!session) {
      if (auth.required) throw new AuthError('authentication-required');
      return null;
    }
    if (auth.required && !(await access.can(docName, session.identity, action))) throw new AuthError('permission-denied', 403);
    return session;
  };
  const closeActiveConnection = (docName: string, identity: VerifiedIdentity, readOnly = false) => {
    server.documents.get(docName)?.getConnections().forEach((connection) => {
      if (connection.context?.identity && principalKey(connection.context.identity) === principalKey(identity)) {
        connection.readOnly = true;
        connection.close({ code: 4403, reason: readOnly ? 'permission-reduced' : 'permission-changed' });
      }
    });
  };
  const closeSessionConnections = (session: SessionContext | null) => {
    if (!session) return;
    server.documents.forEach((document) => document.getConnections().forEach((connection) => {
      if (connection.context?.auth?.token === session.token) connection.close({ code: 4401, reason: 'signed-out' });
    }));
  };
  const validateContract = (contract: CollaborationContract | null, name: string) => {
    requireContract(contract, CURRENT_CONTRACT);
    requireContract(contract, contracts.get(name));
  };
  const versions = new VersionHistoryService(persistence, new FileHistoryStore(resolve(dataDirectory, 'history')), (name) => contracts.get(name), (name, phase) => {
    server.documents.get(name)?.getConnections().forEach((connection) => {
      connection.readOnly = phase !== 'finish' || connection.context?.role === 'viewer';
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
      if (auth.required && data.request.headers.origin) {
        const origin = new URL(data.request.headers.origin);
        const redirectUri = options.auth?.redirectUri ?? process.env.CRDT_OIDC_REDIRECT_URI;
        if (origin.host !== data.request.headers.host && (!redirectUri || origin.origin !== new URL(redirectUri).origin)) throw new WebSocketAccessError('cross-origin-request');
      }
      const session = await auth.resolve(data.request);
      if (auth.required && !session) throw new WebSocketAccessError('authentication-required', 4401);
      const identity = session?.identity ?? null;
      const role = identity && auth.required ? await access.roleFor(data.documentName, identity) : null;
      if (auth.required && !role) throw new WebSocketAccessError('permission-denied');
      if (role === 'viewer') data.connection.readOnly = true;
      const contract = readContractParameters(data.requestParameters);
      validateContract(contract, data.documentName);
      const currentGeneration = await versions.generation(data.documentName);
      const parameter = data.requestParameters.get('restoreGeneration');
      const restoreGeneration = parameter === 'new' ? currentGeneration
        : parameter !== null && /^(0|[1-9]\d*)$/.test(parameter) && Number.isSafeInteger(Number(parameter)) ? Number(parameter) : -1;
      versions.requireGeneration(data.documentName, restoreGeneration);
      metrics.totalConnections += 1;
      metrics.activeConnections += 1;
      const userId = identity ? principalKey(identity) : data.requestParameters.get('userId');
      return { userId: userId && userId.length <= 200 ? userId : undefined, identity, auth: session, role, contract, restoreGeneration };
    },

    async beforeHandleMessage({ context, documentName, connection }) {
      const identity = identityForContext(context);
      if (auth.required) {
        const session = context.auth?.token ? auth.sessions.get(context.auth.token) : context.auth;
        if (!session || session.expiresAt <= (options.auth?.now?.() ?? Date.now()) || !identity || principalKey(session.identity) !== principalKey(identity)) throw new WebSocketAccessError('authentication-expired', 4401);
        const role = await access.roleFor(documentName, identity);
        if (!role) throw new WebSocketAccessError('permission-revoked');
        connection.readOnly = role === 'viewer' || versions.isRestoring(documentName);
      }
      await versions.ready(documentName);
      validateContract(context.contract, documentName);
      versions.requireGeneration(documentName, context.restoreGeneration);
    },

    async connected({ connectionInstance: connection, documentName, context }) {
      if (auth.required && context.auth) {
        const timer = setTimeout(() => connection.close({ code: 4401, reason: 'authentication-expired' }), Math.max(0, context.auth.expiresAt - (options.auth?.now?.() ?? Date.now())));
        timer.unref();
        connection.onClose(() => clearTimeout(timer));
      }
      const send = connection.send.bind(connection);
      connection.send = (message: Uint8Array) => {
        if (versions.isRestoring(documentName)) return;
        try {
          if (auth.required && (!context.auth || context.auth.expiresAt <= (options.auth?.now?.() ?? Date.now()) || context.auth.token && !auth.sessions.get(context.auth.token))) {
            connection.close({ code: 4401, reason: 'authentication-expired' });
            return;
          }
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
      const secure = (request.socket as { encrypted?: boolean }).encrypted === true || request.headers['x-forwarded-proto'] === 'https';
      try {
        if (url.pathname === '/api/metrics' && request.method === 'GET') replyJson(response, metrics);
        if (auth.required && url.pathname.startsWith('/api/') && !['GET', 'HEAD'].includes(request.method ?? 'GET')) {
          if (request.headers['sec-fetch-site'] === 'cross-site') throw new AuthError('cross-origin-request', 403);
          const origin = request.headers.origin;
          const redirectUri = options.auth?.redirectUri ?? process.env.CRDT_OIDC_REDIRECT_URI;
          if (origin && new URL(origin).host !== request.headers.host && (!redirectUri || new URL(origin).origin !== new URL(redirectUri).origin)) throw new AuthError('cross-origin-request', 403);
        }
        if (url.pathname === '/api/auth/me' && request.method === 'GET') {
          const session = await auth.resolve(request);
          const docName = url.searchParams.get('doc');
          const role = session && docName ? await access.roleFor(docName, session.identity) : null;
          replyJson(response, { enabled: auth.required, authenticated: Boolean(session), identity: session?.identity ?? null, role });
        }

        if (url.pathname === '/api/auth/login' && request.method === 'GET') {
          const login = await auth.beginLogin(url.searchParams.get('returnTo') ?? '/');
          const stateCookie = secure ? `${login.stateCookie}; Secure` : login.stateCookie;
          redirect(response, login.url, [stateCookie]);
        }

        if (url.pathname === '/api/auth/callback' && request.method === 'GET') {
          const state = readCookie(request, 'crdt-editor-auth-state');
          const result = await auth.completeLogin(url.searchParams, state);
          await access.recordIdentity(result.session.identity);
          await access.consumeInvitations(result.session.identity);
          const previous = await auth.resolve(request);
          auth.revoke(request);
          closeSessionConnections(previous);
          redirect(response, result.returnTo, [auth.sessionCookie(result.session.token, secure), 'crdt-editor-auth-state=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0']);
        }

        if (url.pathname === '/api/auth/logout' && request.method === 'POST') {
          const session = await auth.resolve(request);
          auth.revoke(request);
          closeSessionConnections(session);
          replyJson(response, { ok: true }, 200, [auth.clearCookie(secure)]);
        }

        if (url.pathname === '/api/documents' && request.method === 'POST') {
          const session = await auth.resolve(request);
          if (!session) throw new AuthError('authentication-required');
          const body = await readJsonBody(request);
          if (typeof body.docName !== 'string' || !body.docName.trim() || body.docName.length > 200) throw new DocumentAccessError('invalid-document-name', 400);
          if (await persistence.loadRecord(body.docName.trim()) || (await versions.list(body.docName.trim())).length > 0) throw new DocumentAccessError('document-already-exists', 409);
          await access.createDocument(body.docName.trim(), session.identity);
          replyJson(response, { created: true, docName: body.docName.trim(), role: 'owner' });
        }

        if (url.pathname === '/api/access' && request.method === 'GET') {
          const docName = url.searchParams.get('doc') || '';
          const session = await authorizeRequest(request, docName, 'manage');
          if (!session) throw new AuthError('authentication-required');
          replyJson(response, { members: await access.list(docName, session.identity), invitations: await access.listInvitations(docName, session.identity) });
        }

        if (url.pathname === '/api/access' && request.method === 'POST') {
          const body = await readJsonBody(request);
          const docName = typeof body.docName === 'string' ? body.docName : '';
          const session = await authorizeRequest(request, docName, 'manage');
          if (!session) throw new AuthError('authentication-required');
          const role = body.role === 'editor' || body.role === 'viewer' ? body.role : null;
          if (!role) throw new DocumentAccessError('invalid-role', 400);
          if (typeof body.email === 'string' && body.email.trim()) {
            replyJson(response, { invitation: await access.invite(docName, body.email, role, session.identity) });
          }
          if (typeof body.issuer === 'string' && typeof body.subject === 'string') {
            const target: VerifiedIdentity = { issuer: body.issuer, subject: body.subject, email: typeof body.email === 'string' ? body.email : undefined, displayName: typeof body.displayName === 'string' ? body.displayName : undefined };
            const member = await access.grant(docName, target, role, session.identity);
            closeActiveConnection(docName, target, role === 'viewer');
            replyJson(response, { member });
          }
          throw new DocumentAccessError('invalid-access-request', 400);
        }

        if (url.pathname === '/api/access' && request.method === 'PATCH') {
          const body = await readJsonBody(request);
          const docName = typeof body.docName === 'string' ? body.docName : '';
          const session = await authorizeRequest(request, docName, 'manage');
          if (!session || typeof body.issuer !== 'string' || typeof body.subject !== 'string' || !['editor', 'viewer', 'owner'].includes(String(body.role))) throw new DocumentAccessError('invalid-access-request', 400);
          const target: VerifiedIdentity = { issuer: body.issuer, subject: body.subject, email: typeof body.email === 'string' ? body.email : undefined, displayName: typeof body.displayName === 'string' ? body.displayName : undefined };
          if (body.role === 'owner') {
            await access.transfer(docName, target, session.identity);
            closeActiveConnection(docName, session.identity);
            replyJson(response, { transferred: true });
          }
          const member = await access.grant(docName, target, body.role as 'editor' | 'viewer', session.identity);
          closeActiveConnection(docName, target, body.role === 'viewer');
          replyJson(response, { member });
        }

        if (url.pathname === '/api/access' && request.method === 'DELETE') {
          const body = await readJsonBody(request);
          const docName = typeof body.docName === 'string' ? body.docName : '';
          const session = await authorizeRequest(request, docName, 'manage');
          if (!session) throw new AuthError('authentication-required');
          if (typeof body.email === 'string') {
            await access.revokeInvitation(docName, body.email, session.identity);
            replyJson(response, { revoked: true });
          }
          if (typeof body.issuer !== 'string' || typeof body.subject !== 'string') throw new DocumentAccessError('invalid-access-request', 400);
          const target: VerifiedIdentity = { issuer: body.issuer, subject: body.subject };
          await access.revoke(docName, target, session.identity);
          closeActiveConnection(docName, target);
          replyJson(response, { revoked: true });
        }

        if (url.pathname === '/api/history' && request.method === 'GET') {
          const docName = url.searchParams.get('doc') || 'default-doc';
          await authorizeRequest(request, docName, 'read');
          replyJson(response, await versions.list(docName, instance.documents.get(docName)));
        }

        if (url.pathname === '/api/history/preview' && request.method === 'GET') {
          const docName = url.searchParams.get('doc') || 'default-doc';
          await authorizeRequest(request, docName, 'read');
          const id = url.searchParams.get('id') || '';
          replyJson(response, await versions.preview(docName, id, instance.documents.get(docName)));
        }

        if (url.pathname === '/api/history/metadata' && request.method === 'POST') {
          const body = await readJsonBody(request);
          if (typeof body.docName !== 'string' || !body.docName || typeof body.id !== 'string' || !body.id) throw new HistoryMetadataError('invalid-metadata');
          await authorizeRequest(request, body.docName, 'manage');
          let result: Awaited<ReturnType<VersionHistoryService['updateMetadata']>>;
          try { result = await versions.updateMetadata(body.docName, body.id, body); }
          catch (error) {
            if (error instanceof HistoryMetadataError) replyJson(response, { applied: false, error: error.reason }, error.status);
            replyJson(response, { applied: false, error: 'metadata-save-failed' }, 503);
          }
          replyJson(response, { applied: true, ...result });
        }

        if ((url.pathname === '/api/history/compare' || url.pathname === '/api/history/revision') && request.method === 'GET') {
          const docName = url.searchParams.get('doc') || 'default-doc';
          await authorizeRequest(request, docName, 'read');
          let result: unknown;
          try {
            const getDocument = () => {
              const document = instance.documents.get(docName);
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
          const session = await authorizeRequest(request, docName, 'manage');
          const id = typeof body.id === 'string' ? body.id : '';
          const userId = session ? principalKey(session.identity) : typeof body.userId === 'string' && body.userId.length <= 100 ? body.userId : '';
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
      } catch (error) {
        if (error === undefined) throw undefined;
        if (error instanceof AuthError) replyJson(response, { error: error.reason }, error.status);
        if (error instanceof DocumentAccessError) replyJson(response, { error: error.reason }, error.status);
        replyJson(response, { error: 'request-failed' }, 500);
      }
    },
  });

  return { server, metrics, contracts, auth, access };
}

