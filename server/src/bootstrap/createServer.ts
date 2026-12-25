import { FileAccessService } from '../infrastructure/security/fileAccess';
import { AiDelegations } from '../infrastructure/security/aiDelegations';
import { AiDocuments } from '../application/services/aiDocuments';
import { AiSharing } from '../application/services/aiSharing';
import { LiveAiDocuments } from '../infrastructure/ai/liveDocuments';
import { StoredSearchDocuments } from '../infrastructure/ai/storedSearchDocuments';
import { FileAiCreationKeys } from '../infrastructure/ai/creationKeys';
import type { AccessService } from '../application/ports/access';
import type { AiDocumentSearch } from '../application/ports/aiDocuments';
import type { WorkspaceService } from '../application/ports/workspace';
import type { HybridDocumentSearchFactory } from '../application/ports/documentSearch';
import { documentTitle } from '../infrastructure/collaboration/documentTitle';
import type { onRequestPayload } from '@hocuspocus/server';
import { canEdit, type AuthFeatures } from '../../../shared/access';
import { createHash, randomUUID } from 'node:crypto';
import { Doc, encodeStateAsUpdate } from 'yjs';
import { DemoDocumentCapacity } from '../infrastructure/collaboration/demoDocumentCapacity';
import type { ServerMetrics } from '../application/ports/serverMetrics';
import { yjsHistoryDocuments } from '../infrastructure/collaboration/yjsHistoryDocuments';
import { HocuspocusSessions } from '../infrastructure/collaboration/hocuspocusSessions';
import {
  Hocuspocus,
  IncomingMessage,
  MessageType,
  onChangePayload,
  onConnectPayload,
  onDisconnectPayload,
  onLoadDocumentPayload,
  onStoreDocumentPayload,
} from '@hocuspocus/server';
import { join, resolve } from 'node:path';
import { FileImageStore } from '../infrastructure/persistence/fileImageStore';
import type { ImageStore } from '../application/ports/imageStore';
import { DocumentCatalog } from '../infrastructure/persistence/documentCatalog';
import { documentStorageKey } from '../infrastructure/persistence/documentStorageKey';
import { DocumentAdminService } from '../application/services/documentAdmin';
import { AdminAccess } from '../presentation/http/adminAccess';
import type { AdministratorAuthorizer } from '../application/ports/administrator';
import { FileDocumentPurger } from '../infrastructure/persistence/documentPurger';
import { DocumentDeletedError } from '../../../shared/documentAdmin';
import { FileHistoryStore } from '../infrastructure/persistence/fileHistoryStore';
import { FileDocumentPersistence } from '../infrastructure/persistence/fileDocumentPersistence';
import { DocumentPersistence } from '../application/ports/documentPersistence';
import { VersionHistoryService } from '../application/services/versionHistory';
import {
  CURRENT_CONTRACT,
  CollaborationContract,
  CompatibilityError,
  readContractParameters,
  requireContract,
  RestoreGenerationError,
} from '../../../shared/compatibility';
import { DocumentContracts } from '../infrastructure/persistence/documentContracts';
import { createHttpHandler } from '../presentation/http/http';
import {
  RequestError,
  RequestSecurity,
  requireDocumentName,
  type SecurityOptions,
} from '../presentation/security/requestSecurity';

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

function byteLength(message: unknown): number {
  if (typeof message === 'string') return Buffer.byteLength(message);
  if (message instanceof Uint8Array) return message.byteLength;
  if (Buffer.isBuffer(message)) return message.byteLength;
  return 0;
}

export interface ServerRuntime {
  server: Hocuspocus;
  metrics: ServerMetrics;
  contracts: DocumentContracts;
  catalog: DocumentCatalog;
}

export interface CreateServerOptions {
  createHybridDocumentSearch?: HybridDocumentSearchFactory;
  aiServiceUrl?: string;
  onApiActivity?: () => void;
  access?: AccessService;
  workspace?: WorkspaceService;
  authRequest?: (data: onRequestPayload, url: URL) => Promise<void>;
  authFeatures?: AuthFeatures;
  closeResources?: () => Promise<void>;
  port?: number;
  address?: string;
  quiet?: boolean;
  stopOnSignals?: boolean;
  persistence?: DocumentPersistence;
  dataDirectory?: string;
  createWorkspaceBackgroundStore?: (legacy: ImageStore) => ImageStore;
  createDocumentSearch?: (
    load: (id: string) => Promise<Uint8Array | undefined>,
  ) => AiDocumentSearch;
  security?: SecurityOptions;
  adminAuthorizer?: AdministratorAuthorizer;
  /** Explicitly isolated legacy protocol fixtures. */
  authentication?: boolean;
}

/** Create a Hocuspocus instance with transport-level counters attached to every WebSocket. */
export function createServer(options: CreateServerOptions = {}): ServerRuntime {
  const metrics = createMetrics();
  const security = new RequestSecurity(options.security);
  const adminAccess = new AdminAccess(options.adminAuthorizer);
  const dataDirectory = resolve(
    options.dataDirectory ?? process.env.CRDT_DATA_DIR ?? 'data',
  );
  const catalog = new DocumentCatalog(dataDirectory);
  const access: AccessService | undefined =
    options.authentication === false
      ? undefined
      : (options.access ?? new FileAccessService(dataDirectory));
  const aiDelegations =
    options.aiServiceUrl && access ? new AiDelegations(access) : undefined;
  let accessRevision = 0;
  const authorizeConnection = async (name: string, token: string) => {
    try {
      return await access?.require(name, token);
    } catch {
      throw { code: 4403, reason: 'access-denied' };
    }
  };
  const capacity = security.publicDemo
    ? new DemoDocumentCapacity(
        dataDirectory,
        security.maxDocuments,
        catalog.deletedKeys(),
      )
    : undefined;
  const persistence =
    options.persistence ?? new FileDocumentPersistence(dataDirectory);
  const contracts = new DocumentContracts(dataDirectory);
  let documentSearch: ReturnType<HybridDocumentSearchFactory> | undefined;
  const images = new FileImageStore(join(dataDirectory, 'images'));
  const backgroundFiles = new FileImageStore(join(dataDirectory, 'workspace-backgrounds'));
  const validateContract = (
    contract: CollaborationContract | null,
    name: string,
  ) => {
    catalog.requireActive(name);
    requireContract(contract, CURRENT_CONTRACT);
    requireContract(contract, contracts.get(name));
  };
  const versions = new VersionHistoryService(
    persistence,
    new FileHistoryStore(resolve(dataDirectory, 'history')),
    { documents: yjsHistoryDocuments, newToken: randomUUID },
    (name) => {
      catalog.requireActive(name);
      return contracts.get(name);
    },
    (name, phase) => {
      if (phase === 'finish') documentSearch?.lifecycle.changed(name);
      server.documents
        .get(name)
        ?.getConnections()
        .forEach((connection) => {
          connection.readOnly =
            phase !== 'finish' ||
            !!(access && !canEdit(connection.context.accessRole ?? 'viewer'));
          if (phase === 'commit')
            connection.close(new RestoreGenerationError('document-restored'));
        });
    },
  );
  const stores = new Set<Promise<void>>();
  const storeDocument = async (data: onStoreDocumentPayload) => {
    if (catalog.isDeleted(documentStorageKey(data.documentName))) return;
    try {
      const bytes = await versions.save(data.documentName, data.document);
      if (catalog.isDeleted(documentStorageKey(data.documentName))) return;
      await catalog.register(data.documentName, data.document, bytes);
      documentSearch?.lifecycle.changed(data.documentName);
      await options.workspace
        ?.syncDocument(data.documentName, documentTitle(data.document))
        .catch(() => {
          console.error('[workspace] metadata update deferred');
        });
      metrics.documentsStored += 1;
      metrics.persistenceBytesWritten += bytes;
    } catch (error) {
      if (!(error instanceof DocumentDeletedError)) throw error;
    }
  };
  const validateConnection = async (data: onConnectPayload) => {
    const startingAccessRevision = accessRevision;
    await catalog.ready();
    catalog.requireActive(data.documentName);
    try {
      requireDocumentName(data.documentName);
    } catch {
      throw { code: 1008, reason: 'invalid-document-name' };
    }
    if (
      !server.documents.has(data.documentName) &&
      server.documents.size >= security.maxDocuments
    ) {
      throw { code: 1013, reason: 'document-limit' };
    }
    const accessToken = access?.token(data.request.headers.cookie) ?? '';
    await authorizeConnection(data.documentName, accessToken);
    const contract = readContractParameters(data.requestParameters);
    validateContract(contract, data.documentName);
    await capacity?.reserve(data.documentName);
    const currentGeneration = await versions.generation(data.documentName);
    const parameter = data.requestParameters.get('restoreGeneration');
    const restoreGeneration =
      parameter === 'new'
        ? currentGeneration
        : parameter !== null &&
            /^(0|[1-9]\d*)$/.test(parameter) &&
            Number.isSafeInteger(Number(parameter))
          ? Number(parameter)
          : -1;
    versions.requireGeneration(data.documentName, restoreGeneration);
    const role = await authorizeConnection(data.documentName, accessToken);
    if (role) data.connection.readOnly = !canEdit(role);
    const userId = access
      ? (await access.account(accessToken))?.id
      : data.requestParameters.get('userId');
    if (startingAccessRevision !== accessRevision)
      throw { code: 4403, reason: 'access-changed' };
    return {
      userId: userId && userId.length <= 100 ? userId : undefined,
      contract,
      restoreGeneration,
      accessToken,
      accessRole: role,
    };
  };
  let aiContent: LiveAiDocuments | undefined;
  const server = new Hocuspocus({
    port: options.port ?? 1234,
    address: options.address ?? '127.0.0.1',
    quiet: options.quiet ?? false,
    stopOnSignals: options.stopOnSignals ?? true,
    debounce: 2500,
    maxDebounce: 30000,
    unloadImmediately: false,

    async onUpgrade({ request, socket, instance }) {
      try {
        security.checkUpgrade(
          request,
          instance.server?.webSocketServer.clients.size ?? 0,
        );
      } catch (error) {
        const status = error instanceof RequestError ? error.status : 503;
        socket.end(
          `HTTP/1.1 ${status} Rejected\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`,
        );
        throw undefined;
      }
    },

    // Authentication frames can arrive before the asynchronous onConnect hook finishes.
    // Secure sessions must pass the authentication hook before Hocuspocus loads a room.
    async onConnect(data: onConnectPayload) {
      if (access) {
        await authorizeConnection(
          data.documentName,
          access.token(data.request.headers.cookie),
        );
        return;
      }
      return validateConnection(data);
    },
    ...(access ? { onAuthenticate: validateConnection } : {}),

    async beforeHandleMessage({
      context,
      documentName,
      socketId,
      update,
      connection,
    }) {
      await aiContent?.ready(documentName);
      const startingAccessRevision = accessRevision;
      security.checkMessage(socketId, update);
      if (access) {
        const message = new IncomingMessage(update);
        message.readVarString();
        if (message.readVarUint() === MessageType.BroadcastStateless)
          throw { code: 1008, reason: 'stateless-broadcast-denied' };
      }
      await versions.ready(documentName);
      validateContract(context.contract, documentName);
      versions.requireGeneration(documentName, context.restoreGeneration);
      const role = await authorizeConnection(documentName, context.accessToken);
      const actor = await access?.account(context.accessToken);
      await aiContent?.ready(documentName);
      validateContract(context.contract, documentName);
      versions.requireGeneration(documentName, context.restoreGeneration);
      if (
        access &&
        (role !== context.accessRole ||
          actor?.id !== context.userId ||
          startingAccessRevision !== accessRevision)
      ) {
        connection.readOnly = true;
        throw { code: 4403, reason: 'access-changed' };
      }
      if (role)
        connection.readOnly =
          !canEdit(role) || versions.isRestoring(documentName);
    },

    async connected({ connectionInstance: connection, documentName, context }) {
      context.counted = true;
      metrics.totalConnections += 1;
      metrics.activeConnections += 1;
      const send = connection.send.bind(connection);
      let outgoing = Promise.resolve();
      connection.send = (message: Uint8Array) => {
        // Preserve protocol ordering while asynchronous authorization is checked.
        outgoing = outgoing
          .then(async () => {
            const startingAccessRevision = accessRevision;
            if (versions.isRestoring(documentName)) return;
            try {
              const role = await authorizeConnection(
                documentName,
                context.accessToken,
              );
              if (
                access &&
                (role !== context.accessRole ||
                  (await access.account(context.accessToken))?.id !==
                    context.userId ||
                  startingAccessRevision !== accessRevision)
              ) {
                connection.readOnly = true;
                connection.close({ code: 4403, reason: 'access-changed' });
                return;
              }
              validateContract(context.contract, documentName);
              versions.requireGeneration(
                documentName,
                context.restoreGeneration,
              );
            } catch (error) {
              connection.readOnly = true;
              if (
                access &&
                !(await access.roleForKey(
                  documentStorageKey(documentName),
                  context.accessToken,
                ))
              ) {
                connection.close({ code: 4403, reason: 'access-denied' });
                return;
              }
              connection.close(
                error instanceof CompatibilityError ||
                  error instanceof RestoreGenerationError ||
                  error instanceof DocumentDeletedError
                  ? error
                  : new CompatibilityError('contract-unavailable'),
              );
              return;
            }
            send(message);
          })
          .catch(() => {
            connection.readOnly = true;
            connection.close({ code: 4403, reason: 'access-denied' });
          });
      };
      connection.sendStateless(
        JSON.stringify({
          type: 'compatibility',
          contract: contracts.get(documentName),
          restoreGeneration: context.restoreGeneration,
        }),
      );
    },

    async onListen({ instance }) {
      if (instance.server) {
        instance.server.webSocketServer.options.maxPayload =
          security.maxPayloadBytes;
        instance.server.webSocketServer.options.perMessageDeflate = false;
        instance.server.httpServer.requestTimeout = 30_000;
        instance.server.httpServer.headersTimeout = 15_000;
        instance.server.httpServer.maxHeadersCount = 50;
      }
      instance.server?.webSocketServer.on(
        'connection',
        (socket: {
          on: (event: string, listener: (message: Uint8Array) => void) => void;
          send: (message: unknown, ...args: any[]) => void;
        }) => {
          socket.on('message', (message: Uint8Array) => {
            metrics.messagesIn += 1;
            metrics.totalMessages += 1;
            metrics.totalBytesIn += byteLength(message);
          });
          const send = socket.send.bind(socket);
          socket.send = ((
            message: Parameters<typeof socket.send>[0],
            ...args: any[]
          ) => {
            metrics.messagesOut += 1;
            metrics.totalMessages += 1;
            metrics.totalBytesOut += byteLength(message);
            return (send as (...args: any[]) => void)(message, ...args);
          }) as typeof socket.send;
        },
      );
    },

    async onDisconnect(data: onDisconnectPayload) {
      if (data.context?.counted)
        metrics.activeConnections = Math.max(0, metrics.activeConnections - 1);
    },

    async onLoadDocument(data: onLoadDocumentPayload) {
      await catalog.ready();
      catalog.requireActive(data.documentName);
      await versions.load(data.documentName, data.document);
      await catalog.register(data.documentName, data.document);
      metrics.documentsLoaded += 1;
      return data.document;
    },

    async onChange(data: onChangePayload) {
      if (catalog.isDeleted(documentStorageKey(data.documentName))) return;
      versions.observe(data.documentName, data.document, data.context?.userId);
      documentSearch?.lifecycle.changed(data.documentName);
    },

    onStoreDocument(data: onStoreDocumentPayload) {
      const task = storeDocument(data);
      stores.add(task);
      return task.finally(() => stores.delete(task));
    },

    async onDestroy() {
      try {
        await Promise.allSettled([...stores]);
        await documentSearch?.lifecycle.close();
      } finally {
        try {
          await catalog.close();
        } finally {
          await options.closeResources?.();
        }
      }
    },

    onRequest: (data) => handleRequest(data),
  });

  const purger =
    persistence instanceof FileDocumentPersistence
      ? new FileDocumentPurger(dataDirectory, persistence, images)
      : null;
  const admin = new DocumentAdminService({
    catalog,
    sessions: new HocuspocusSessions(server),
    versions,
    access,
    purge: purger
      ? async (key) => {
          await purger.purge(key);
          await access?.retire?.(key);
        }
      : null,
    releaseCapacity: async (key) => {
      await capacity?.releaseStorageKey(key);
    },
  });
  if ((options.aiServiceUrl || options.createHybridDocumentSearch) && persistence instanceof FileDocumentPersistence)
    aiContent = new LiveAiDocuments({
      server,
      versions,
      persistence,
      catalog,
      admin,
      workspace: options.workspace,
      validate: (id) => validateContract(CURRENT_CONTRACT, id),
    });
  if (aiContent && options.createHybridDocumentSearch) {
    documentSearch = options.createHybridDocumentSearch(
      aiContent, () => accessRevision,
      new StoredSearchDocuments(persistence, id => validateContract(CURRENT_CONTRACT, id)),
    );
    documentSearch.lifecycle.start();
  }
  const accessChanged = async () => {
    accessRevision++;
    access?.invalidate?.();
    for (const [name, document] of server.documents) {
      for (const connection of document.getConnections()) {
        try {
          const role = await access?.roleForKey(
            documentStorageKey(name),
            connection.context.accessToken,
          );
          if (
            !role ||
            role !== connection.context.accessRole ||
            (await access?.account(connection.context.accessToken))?.id !==
              connection.context.userId
          ) {
            connection.readOnly = true;
            connection.close({ code: 4403, reason: 'access-changed' });
          }
        } catch {
          connection.readOnly = true;
          connection.close({ code: 4403, reason: 'access-denied' });
        }
      }
    }
  };
  const fingerprint = (parts: unknown[]) =>
    createHash('sha256').update(JSON.stringify(parts)).digest('hex');
  const handleRequest = createHttpHandler({
    aiSearch: documentSearch?.application,
    aiServiceUrl: options.aiServiceUrl,
    aiDelegations,
    aiDocuments:
      aiContent && access && options.workspace
        ? new AiDocuments(
            access,
            options.workspace,
            aiContent,
            new FileAiCreationKeys(dataDirectory),
            () => accessRevision,
            fingerprint,
            options.createDocumentSearch?.((id) => persistence.load(id)),
          )
        : undefined,
    aiSharing:
      aiContent && access?.sharing
        ? new AiSharing(access, accessChanged, fingerprint)
        : undefined,
    onApiActivity: options.onApiActivity,
    versions,
    security,
    metrics,
    validateContract,
    images,
    catalog,
    admin,
    adminAccess,
    access,
    workspace: options.workspace,
    backgrounds: options.createWorkspaceBackgroundStore?.(backgroundFiles) ?? backgroundFiles,
    keyOf: documentStorageKey,
    authRequest: options.authRequest,
    authFeatures: options.authFeatures,
    documentCreated: async (name, title) => {
      const document = new Doc();
      try {
        if (title) document.getMap('documentSettings').set('title', title);
        const state = encodeStateAsUpdate(document);
        await persistence.store(name, state, 0);
        await catalog.register(name, document, state.byteLength);
        documentSearch?.lifecycle.changed(name);
      } finally {
        document.destroy();
      }
    },
    renameDocument: async (name, title, token) => {
      await access?.require(name, token, 'edit');
      validateContract(CURRENT_CONTRACT, name);
      const direct = await server.openDirectConnection(name);
      try {
        await versions.ready(name);
        const startingAccessRevision = accessRevision;
        await access?.require(name, token, 'edit');
        if (startingAccessRevision !== accessRevision)
          throw new RequestError(409, 'access-changed');
        validateContract(CURRENT_CONTRACT, name);
        if (versions.isRestoring(name))
          throw new RequestError(409, 'document-restoring');
        direct.document!.getMap('documentSettings').set('title', title);
        try {
          await options.workspace?.syncDocument(name, title);
        } catch {
          throw new RequestError(503, 'document-renamed-refresh-pending');
        }
      } finally {
        await direct.disconnect();
      }
    },
    accessChanged,
  });
  return { server, metrics, contracts, catalog };
}
