import {
  createServer as httpServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import WebSocket from 'ws';
import {
  HocuspocusProvider,
  HocuspocusProviderWebsocket,
} from '@hocuspocus/provider';
import {
  CURRENT_CONTRACT,
  contractParameters,
} from '../../shared/compatibility';
import { waitForSynced } from './benchmarks/runtime';
import {
  createServer,
  type CreateServerOptions,
} from '../../server/src/bootstrap/createServer';
import { FileAccessService } from '../../server/src/infrastructure/security/fileAccess';
import { FileDocumentPersistence } from '../../server/src/infrastructure/persistence/fileDocumentPersistence';
import { documentStorageKey } from '../../server/src/infrastructure/persistence/documentStorageKey';
import type { WorkspaceService } from '../../server/src/application/ports/workspace';
import type { HybridDocumentSearchFactory } from '../../server/src/application/ports/documentSearch';
import { firstParagraphText, seedRichDocument } from './crdt-structure';

const cleanup: Array<() => Promise<unknown> | void> = [];
afterEach(async () => {
  for (const dispose of cleanup.splice(0).reverse()) await dispose();
});
const actionId = 'approved_action_0123456789012345';

async function fixture(
  persistenceFactory?: (directory: string) => FileDocumentPersistence,
  createDocumentSearch?: CreateServerOptions['createDocumentSearch'],
  createHybridDocumentSearch?: HybridDocumentSearchFactory,
) {
  const directory = await mkdtemp(join(tmpdir(), 'syncwrite-ai-http-'));
  cleanup.push(() => rm(directory, { recursive: true, force: true }));
  const access = new FileAccessService(directory);
  const alice = await access.register(
    { email: 'alice@example.test', name: 'Alice', password: 'pass' },
    '',
  );
  const bob = await access.register(
    { email: 'bob@example.test', name: 'Bob', password: 'pass' },
    '',
  );
  let handler: (
    request: IncomingMessage,
    response: ServerResponse,
  ) => Promise<void> = async (_request, response) => {
    response.end('{}');
  };
  const upstream = httpServer((request, response) => {
    void handler(request, response).catch(() => {
      response.statusCode = 500;
      response.end('{}');
    });
  });
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  cleanup.push(
    () =>
      new Promise<void>((resolve) => {
        upstream.closeAllConnections();
        upstream.close(() => resolve());
      }),
  );
  const endpoint = `http://127.0.0.1:${(upstream.address() as { port: number }).port}`;
  const workspace = {
    syncDocument: async () => {},
    deleted: async () => {},
    documents: async (token: string) => ({
      items: (await runtime.catalog.list())
        .filter(
          (item) =>
            item.docId &&
            !item.deletedAt &&
            access.roleForKey(item.storageKey, token),
        )
        .map((item) => ({ id: item.docId })),
      nextCursor: null,
    }),
  } as unknown as WorkspaceService;
  const runtime = createServer({
    port: 0,
    dataDirectory: directory,
    access,
    workspace,
    persistence: persistenceFactory?.(directory),
    createDocumentSearch,
    createHybridDocumentSearch,
    aiServiceUrl: endpoint,
    quiet: true,
    stopOnSignals: false,
  });
  await runtime.server.listen();
  cleanup.push(() => runtime.server.destroy());
  const doc = access.create(alice.token);
  const connection = await runtime.server.openDirectConnection(doc);
  await connection.transact((document) => {
    seedRichDocument(document, [{ text: 'Hello world' }]);
    firstParagraphText(document).format(6, 5, { bold: true });
    document.getMap('documentSettings').set('title', 'Report');
  });
  await connection.disconnect();
  const origin = runtime.server.httpURL;
  const callback = (
    request: IncomingMessage,
    path: string,
    method = 'GET',
    body?: object,
    revision?: string,
    searchVersion?: string,
  ) =>
    fetch(origin + '/api/ai' + path, {
      method,
      headers: {
        Authorization: request.headers.authorization ?? '',
        'Idempotency-Key': actionId,
        ...(searchVersion ? { 'X-SyncWrite-Search': searchVersion } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(revision ? { 'If-Match': `"${revision}"` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  const proxy = (path: string, token = alice.token, method = 'POST') =>
    fetch(origin + '/ai-api/v1' + path, {
      method,
      headers: { Cookie: `syncwrite_session=${token}`, 'X-SyncWrite-AI': '1' },
    });
  const forward = (
    operation: (request: IncomingMessage) => Promise<Response>,
  ) => {
    handler = async (request, response) => {
      const result = await operation(request);
      response.writeHead(result.status, { 'Content-Type': 'application/json' });
      response.end(await result.text());
    };
  };
  const read = async (token = alice.token) => {
    forward((request) => callback(request, `/documents/${doc}`));
    const response = await proxy('/session', token);
    return { response, body: await response.json() };
  };
  return {
    ...runtime,
    directory,
    access,
    alice,
    bob,
    doc,
    proxy,
    callback,
    forward,
    read,
    setHandler: (value: typeof handler) => {
      handler = value;
    },
  };
}

it('brokers authenticated sessions without forwarding cookie or user-supplied bearer headers', async () => {
  const f = await fixture();
  let seenCookie: string | undefined;
  f.forward((request) => {
    seenCookie = request.headers.cookie;
    return f.callback(request, '/session');
  });
  const result = await f.proxy('/session');
  expect(result.status).toBe(200);
  expect((await result.json()).user_id).toBe(f.alice.account.id);
  expect(seenCookie).toBeUndefined();
  expect((await f.proxy('/session', '')).status).toBe(401);
  expect((await fetch(f.server.httpURL + '/api/ai/session')).status).toBe(401);
});

it('delegates search identity, validates queries and connects the indexing lifecycle', async () => {
  const lifecycle = { changed: vi.fn(), start: vi.fn(), close: vi.fn(async () => {}) };
  const search = vi.fn(async () => ({
    sources: [], coverage: 'indexed_accessible_documents' as const,
    retrieval: 'hybrid' as const, degraded: false, indexing_pending: false,
  }));
  const f = await fixture(undefined, undefined, () => ({ application: { search }, lifecycle }));
  f.forward(request => f.callback(request, '/search', 'POST', { query: '  convergence  ' }, undefined, 'passages-v1'));
  expect((await f.proxy('/session')).status).toBe(200);
  expect(search).toHaveBeenCalledWith(
    expect.objectContaining({ account: expect.objectContaining({ id: f.alice.account.id }) }),
    'convergence',
  );
  expect(lifecycle.start).toHaveBeenCalledOnce();
  await vi.waitFor(() => expect(lifecycle.changed).toHaveBeenCalledWith(f.doc));
  for (const body of [{ query: ' ' }, { query: 12 }, { query: 'valid', user_id: 'bob' }]) {
    f.forward(request => f.callback(request, '/search', 'POST', body, undefined, 'passages-v1'));
    expect((await f.proxy('/session')).status).toBe(400);
  }
  expect(search).toHaveBeenCalledOnce();
  expect((await fetch(f.server.httpURL + '/api/ai/search', { method: 'POST' })).status).toBe(401);
});

it('read-only chat delegation cannot execute a model-requested write', async () => {
  const f = await fixture();
  const { body } = await f.read();
  f.forward((request) =>
    f.callback(
      request,
      `/documents/${f.doc}`,
      'PATCH',
      { title: 'Unapproved' },
      body.revision,
    ),
  );
  expect((await f.proxy('/session')).status).toBe(403);
  expect((await f.read()).body.title).toBe('Report');
});

it('preserves AI busy status and retry timing through the authenticated gateway', async () => {
  const f = await fixture();
  f.setHandler(async (_request, response) => {
    response.writeHead(503, { 'Content-Type': 'application/json', 'Retry-After': '2' });
    response.end(JSON.stringify({ error: 'agent_busy', retry_after_seconds: 2 }));
  });
  const result = await f.proxy('/session');
  expect(result.status).toBe(503);
  expect(result.headers.get('retry-after')).toBe('2');
  expect(await result.json()).toEqual({ error: 'agent_busy', retry_after_seconds: 2 });
});

it('commits a confirmed edit once, preserves marks and rejects changed payload under the same action', async () => {
  const f = await fixture();
  const before = (await f.read()).body;
  const apply = (replacement: string) => {
    f.forward((request) =>
      f.callback(
        request,
        `/documents/${f.doc}`,
        'PATCH',
        { find_text: 'Hello', replacement },
        before.revision,
      ),
    );
    return f.proxy(`/actions/${actionId}/confirm`);
  };
  const first = await apply('Welcome');
  expect(first.status).toBe(200);
  const committed = await first.json();
  expect((await apply('Welcome')).status).toBe(200);
  expect((await apply('Different')).status).toBe(409);
  const after = (await f.read()).body;
  expect(after.text).toBe('Welcome world');
  expect(after.revision).toBe(committed.revision);
  expect(after.revision).not.toBe(before.revision);
  const live = await f.server.openDirectConnection(f.doc);
  expect(
    JSON.stringify(live.document!.getXmlFragment('default').toJSON()),
  ).toContain('bold');
  await live.disconnect();
  const record = await new FileDocumentPersistence(f.directory).loadRecord(
    f.doc,
  );
  expect(record!.receipts).toHaveLength(1);
});

it('rejects stale revisions without changing the document', async () => {
  const f = await fixture();
  const before = (await f.read()).body;
  const live = await f.server.openDirectConnection(f.doc);
  await live.transact((document) =>
    document.getMap('documentSettings').set('title', 'Peer title'),
  );
  await live.disconnect();
  f.forward((request) =>
    f.callback(
      request,
      `/documents/${f.doc}`,
      'PATCH',
      { title: 'AI title' },
      before.revision,
    ),
  );
  expect((await f.proxy(`/actions/${actionId}/confirm`)).status).toBe(409);
  expect((await f.read()).body.title).toBe('Peer title');
});

it('rejects malformed changes and missing revisions before creating a mutation receipt', async () => {
  const f = await fixture();
  const before = (await f.read()).body;
  const invalidChanges = [
    {},
    { owner_id: f.bob.account.id },
    { title: '' },
    { title: 'x'.repeat(81) },
    { title: 12 },
    { find_text: 'Hello' },
    { replacement: 'Hi' },
    { find_text: '', replacement: 'Hi' },
    { find_text: 'Hello', replacement: 'Hi', append_text: 'Additional text' },
    { append_text: 'x'.repeat(16001) },
    { find_text: 'Hello', replacement: null },
  ];
  for (const change of invalidChanges) {
    f.forward((request) =>
      f.callback(
        request,
        `/documents/${f.doc}`,
        'PATCH',
        change,
        before.revision,
      ),
    );
    expect((await f.proxy(`/actions/${actionId}/confirm`)).status).toBe(400);
  }
  for (const revision of [undefined, 'invalid revision']) {
    f.forward((request) =>
      f.callback(
        request,
        `/documents/${f.doc}`,
        'PATCH',
        { title: 'Must not apply' },
        revision,
      ),
    );
    expect((await f.proxy(`/actions/${actionId}/confirm`)).status).toBe(409);
  }
  expect((await f.read()).body).toEqual(before);
  const stored = await new FileDocumentPersistence(f.directory).loadRecord(
    f.doc,
  );
  expect(stored?.receipts ?? []).toEqual([]);
});

it('applies a rename and paragraph append together, preserving existing rich text and replay behavior', async () => {
  const f = await fixture();
  const before = (await f.read()).body;
  const apply = () => {
    f.forward((request) =>
      f.callback(
        request,
        `/documents/${f.doc}`,
        'PATCH',
        {
          title: 'Approved report',
          append_text: 'First new paragraph.\nSecond new paragraph.',
        },
        before.revision,
      ),
    );
    return f.proxy(`/actions/${actionId}/confirm`);
  };
  expect((await apply()).status).toBe(200);
  expect((await apply()).status).toBe(200);
  const after = (await f.read()).body;
  expect(after.title).toBe('Approved report');
  expect(after.text).toBe(
    'Hello world\nFirst new paragraph.\nSecond new paragraph.',
  );
  const live = await f.server.openDirectConnection(f.doc);
  try {
    expect(firstParagraphText(live.document!).toString()).toContain(
      '<bold>world</bold>',
    );
  } finally {
    await live.disconnect();
  }
});

it.each(['viewer', 'commenter'] as const)(
  '%s may read but cannot approve document edits',
  async (role) => {
    const f = await fixture();
    const invite = f.access.share(f.doc, f.alice.token, {
      email: f.bob.account.email,
      role,
    });
    f.access.accept(f.doc, f.bob.token, invite.invitationToken);
    const before = await f.read(f.bob.token);
    expect(before.response.status).toBe(200);
    expect(before.body.role).toBe(role);
    f.forward((request) =>
      f.callback(
        request,
        `/documents/${f.doc}`,
        'PATCH',
        { title: 'Forbidden' },
        before.body.revision,
      ),
    );
    expect(
      (await f.proxy(`/actions/${actionId}/confirm`, f.bob.token)).status,
    ).toBe(403);
  },
);

it('an unshared account cannot list or read another account document', async () => {
  const f = await fixture();
  expect((await f.read(f.bob.token)).response.status).toBe(403);
  f.forward((request) => f.callback(request, '/documents'));
  const response = await f.proxy('/session', f.bob.token);
  expect(await response.json()).toEqual({ documents: [], has_more: false });
});

it('searches as the delegated account over persisted documents and validates the query', async () => {
  const search = vi.fn(async (_user: string, _query: string) => ({
    document_ids: ['match'],
    has_more: false,
    incomplete: false,
  }));
  let load!: (id: string) => Promise<Uint8Array | undefined>;
  const f = await fixture(undefined, (loader) => {
    load = loader;
    return { search };
  });
  const send = (body: object) => {
    f.forward((request) => f.callback(request, '/search', 'POST', body));
    return f.proxy('/session', f.bob.token);
  };
  const result = await send({ query: ' báo cáo ' });
  expect(result.status).toBe(200);
  expect(await result.json()).toEqual({
    document_ids: ['match'],
    has_more: false,
    incomplete: false,
  });
  expect(search.mock.calls).toEqual([[f.bob.account.id, 'báo cáo']]);
  for (const body of [{}, { query: ' ' }, { query: 'a'.repeat(1001) }])
    expect((await send(body)).status).toBe(400);
  f.forward((request) => f.callback(request, '/search'));
  expect((await f.proxy('/session')).status).toBe(405);

  const stored = new Y.Doc();
  Y.applyUpdate(stored, (await load(f.doc))!);
  expect(firstParagraphText(stored).toString()).toContain('world');
});

it('reports document search as unavailable without an index', async () => {
  const f = await fixture();
  f.forward((request) => f.callback(request, '/search', 'POST', { query: 'a' }));
  expect((await f.proxy('/session')).status).toBe(503);
});

it('a failed atomic save leaves live content unchanged and clears the mutation fence', async () => {
  class FailingPersistence extends FileDocumentPersistence {
    override async storeWithReceipt(): Promise<void> {
      throw new Error('disk unavailable');
    }
  }
  const f = await fixture((directory) => new FailingPersistence(directory));
  const before = (await f.read()).body;
  f.forward((request) =>
    f.callback(
      request,
      `/documents/${f.doc}`,
      'PATCH',
      { title: 'Must not apply' },
      before.revision,
    ),
  );
  expect((await f.proxy(`/actions/${actionId}/confirm`)).status).toBe(503);
  expect((await f.read()).body.title).toBe('Report');
});

it('holds collaborative messages during the atomic commit and merges them after release', async () => {
  let saving!: () => void;
  let release!: () => void;
  const started = new Promise<void>((resolve) => {
    saving = resolve;
  });
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  class BlockingPersistence extends FileDocumentPersistence {
    override async storeWithReceipt(
      ...args: Parameters<FileDocumentPersistence['storeWithReceipt']>
    ) {
      saving();
      await hold;
      return super.storeWithReceipt(...args);
    }
  }
  const f = await fixture((directory) => new BlockingPersistence(directory));
  class CookieSocket extends WebSocket {
    constructor(url: string) {
      super(url, { headers: { Cookie: `syncwrite_session=${f.alice.token}` } });
    }
  }
  const document = new Y.Doc();
  const socket = new HocuspocusProviderWebsocket({
    url: f.server.webSocketURL,
    WebSocketPolyfill: CookieSocket,
    connect: false,
    quiet: true,
    parameters: {
      ...contractParameters(CURRENT_CONTRACT),
      restoreGeneration: 'new',
    },
  });
  const provider = new HocuspocusProvider({
    name: f.doc,
    document,
    websocketProvider: socket,
    token: 'cookie-session',
    broadcast: false,
    preserveConnection: false,
    quiet: true,
  });
  cleanup.push(() => {
    release();
    provider.destroy();
    socket.destroy();
    document.destroy();
  });
  void provider.connect();
  await waitForSynced(provider);
  const before = (await f.read()).body;
  f.forward((request) =>
    f.callback(
      request,
      `/documents/${f.doc}`,
      'PATCH',
      { title: 'Approved title' },
      before.revision,
    ),
  );
  const commit = f.proxy(`/actions/${actionId}/confirm`);
  const liveText = () =>
    firstParagraphText(f.server.documents.get(f.doc)!)
      .toDelta()
      .map((part: { insert: unknown }) => part.insert)
      .join('');
  try {
    await started;
    const connection = f.server.documents.get(f.doc)!.getConnections()[0];
    const received = once(connection.webSocket, 'message');
    firstParagraphText(document).insert(11, ' from peer');
    await received;
    expect(liveText()).toBe('Hello world');
  } finally {
    release();
  }
  expect((await commit).status).toBe(200);
  await vi.waitFor(() => expect(liveText()).toBe('Hello world from peer'));
  expect(
    f.server.documents.get(f.doc)!.getMap('documentSettings').get('title'),
  ).toBe('Approved title');
});

it('creation retries reuse their document ID and never append initial content twice', async () => {
  const f = await fixture();
  const create = () => {
    f.forward((request) =>
      f.callback(request, '/documents', 'POST', {
        title: 'New report',
        text: 'One paragraph',
      }),
    );
    return f.proxy(`/actions/${actionId}/confirm`);
  };
  const first = await create();
  expect(first.status).toBe(201);
  const one = await first.json();
  const second = await create();
  expect(second.status).toBe(201);
  expect((await second.json()).id).toBe(one.id);
  f.forward((request) => f.callback(request, `/documents/${one.id}`));
  expect((await (await f.proxy('/session')).json()).text).toBe('One paragraph');
});

it('confirmed deletion keeps a durable receipt after purging document content', async () => {
  const f = await fixture();
  const before = (await f.read()).body;
  const remove = () => {
    f.forward((request) =>
      f.callback(
        request,
        `/documents/${f.doc}`,
        'DELETE',
        undefined,
        before.revision,
      ),
    );
    return f.proxy(`/actions/${actionId}/confirm`);
  };
  expect((await remove()).status).toBe(200);
  const permission = vi.spyOn(f.access, 'require').mockImplementation(() => {
    throw new Error('Deleted SQL rows no longer grant access');
  });
  try {
    expect((await remove()).status).toBe(200);
  } finally {
    permission.mockRestore();
  }
  expect((await f.read()).response.status).toBe(410);
  const entry = (await f.catalog.list()).find(
    (item) => item.storageKey === documentStorageKey(f.doc),
  );
  expect(entry!.deletionReceipt!.id).toBe(actionId);
});

it('sharing proposals require an owner confirmation and replay without changing membership twice', async () => {
  const f = await fixture();
  const invite = f.access.share(f.doc, f.alice.token, {
    email: f.bob.account.email,
    role: 'viewer',
  });
  f.access.accept(f.doc, f.bob.token, invite.invitationToken);
  f.forward((request) => f.callback(request, `/documents/${f.doc}/sharing`));
  const before = await (await f.proxy('/session')).json();
  const change = () => {
    f.forward((request) =>
      f.callback(
        request,
        `/documents/${f.doc}/sharing`,
        'PATCH',
        { email: f.bob.account.email, role: 'commenter' },
        before.revision,
      ),
    );
    return f.proxy(`/actions/${actionId}/confirm`);
  };
  expect((await change()).status).toBe(200);
  expect((await change()).status).toBe(200);
  expect(f.access.info(f.doc, f.bob.token).role).toBe('commenter');
  expect(f.access.sharing(f.doc, f.alice.token).members).toHaveLength(1);
  f.forward((request) => f.callback(request, `/documents/${f.doc}/sharing`));
  expect((await f.proxy('/session', f.bob.token)).status).toBe(403);
});

it('a changed sharing revision blocks approval without undoing a peer role change', async () => {
  const f = await fixture();
  f.forward((request) => f.callback(request, `/documents/${f.doc}/sharing`));
  const before = await (await f.proxy('/session')).json();
  f.access.share(f.doc, f.alice.token, {
    email: f.bob.account.email,
    role: 'viewer',
  });
  f.forward((request) =>
    f.callback(
      request,
      `/documents/${f.doc}/sharing`,
      'PATCH',
      { email: f.bob.account.email, role: null },
      before.revision,
    ),
  );
  expect((await f.proxy(`/actions/${actionId}/confirm`)).status).toBe(409);
  expect(f.access.sharing(f.doc, f.alice.token).members).toEqual([
    { email: f.bob.account.email, role: 'viewer' },
  ]);
});

it('a confirmation capability cannot execute a different action ID', async () => {
  const f = await fixture();
  const before = (await f.read()).body;
  f.forward((request) =>
    f.callback(
      request,
      `/documents/${f.doc}`,
      'PATCH',
      { title: 'Wrong action' },
      before.revision,
    ),
  );
  expect(
    (await f.proxy('/actions/different_action_0123456789/confirm')).status,
  ).toBe(403);
  expect((await f.read()).body.title).toBe('Report');
});

it('aborting a streaming proxy closes upstream and invalidates its callback credential', async () => {
  const f = await fixture();
  let credential = '';
  let closed!: () => void;
  const upstreamClosed = new Promise<void>((resolve) => {
    closed = resolve;
  });
  f.setHandler(async (request, response) => {
    credential = request.headers.authorization!;
    response.on('close', closed);
    response.writeHead(200, { 'Content-Type': 'text/event-stream' });
    response.write('event: delta\ndata: {"text":"first"}\n\n');
  });
  const abort = new AbortController();
  const response = await fetch(
    f.server.httpURL + `/ai-api/v1/conversations/stream/messages`,
    {
      method: 'POST',
      headers: {
        Cookie: `syncwrite_session=${f.alice.token}`,
        'X-SyncWrite-AI': '1',
      },
      signal: abort.signal,
    },
  );
  const reader = response.body!.getReader();
  expect(new TextDecoder().decode((await reader.read()).value)).toContain(
    'first',
  );
  abort.abort();
  await upstreamClosed;
  await expect
    .poll(
      async () =>
        (
          await fetch(f.server.httpURL + '/api/ai/session', {
            headers: { Authorization: credential },
          })
        ).status,
    )
    .toBe(401);
});
