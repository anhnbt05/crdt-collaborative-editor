import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test as base, type BrowserContext, type Page } from '@playwright/test';
import * as Y from 'yjs';
import type { HistoryEntry } from '../../../client/src/features/history/model/historyModel';
import { VersionHistoryService } from '../../../server/src/application/services/versionHistory';
import { createServer, type ServerRuntime } from '../../../server/src/bootstrap/createServer';
import { yjsHistoryDocuments } from '../../../server/src/infrastructure/collaboration/yjsHistoryDocuments';
import { FileDocumentPersistence } from '../../../server/src/infrastructure/persistence/fileDocumentPersistence';
import { FileHistoryStore } from '../../../server/src/infrastructure/persistence/fileHistoryStore';
import { CURRENT_CONTRACT } from '../../../shared/compatibility';
import { seedRichDocument } from '../../src/crdt-structure';
import { useCollaborationServer } from '../helpers/collaboration';
import { openDocument, openHistoryPanel, selectHistoryVersion } from '../helpers/history';

function historyFixture(runtime: ServerRuntime, directory: string) {
  const { server } = runtime;
  const persistence = new FileDocumentPersistence(directory);
  const seedService = new VersionHistoryService(persistence, new FileHistoryStore(join(directory, 'history')), {
    documents: yjsHistoryDocuments, newToken: () => crypto.randomUUID(),
  });
  const api = server.httpURL + '/api/history';

  async function attach(context: BrowserContext) {
    await useCollaborationServer(context, server.webSocketURL);
    await context.route(url => /^\/api\/(history|images)(\/|$)/.test(url.pathname), async route => {
      const url = new URL(route.request().url());
      const response = await route.fetch({ url: server.httpURL + url.pathname + url.search });
      await route.fulfill({ response });
    });
  }

  async function read<T>(path: string, query: Record<string, string>): Promise<T> {
    const response = await fetch(api + path + '?' + new URLSearchParams(query));
    expect(response.status, response.url).toBe(200);
    return response.json() as Promise<T>;
  }

  const versions = (doc: string) => read<HistoryEntry[]>('', { doc });
  const preview = (doc: string, id: string) =>
    read<{ html: string; precondition: string }>('/preview', { doc, id });

  async function restore(docName: string, id: string) {
    const { precondition } = await preview(docName, id);
    return fetch(api + '/restore', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ docName, id, contract: CURRENT_CONTRACT, precondition }),
    });
  }

  async function seed(page: Page, name: string, original = 'Original', live = 'Live') {
    const document = new Y.Doc();
    try {
      seedRichDocument(document, [{ text: original }]);
      await seedService.save(name, document);
    } finally {
      document.destroy();
    }
    await openDocument(page, name);
    const editor = page.locator('.tiptap-editor');
    await expect(editor).toHaveText(original);
    await editor.fill(live);
    await expect.poll(async () => (await versions(name)).length).toBe(2);
    const [latest, first] = await versions(name);
    expect((await preview(name, latest.id)).html).toContain(live);
    return first.id;
  }

  async function showOriginal(page: Page, originalText = 'Original') {
    const panel = await openHistoryPanel(page);
    const name = new URL(page.url()).searchParams.get('doc')!;
    const original = (await versions(name)).at(-1)!;
    await selectHistoryVersion(panel, original.id);
    await expect(panel.frameLocator('iframe').locator('body')).toHaveText(originalText);
    return panel;
  }

  return { ...runtime, persistence, seedService, api, attach, versions, preview, restore, seed, showOriginal };
}

export const test = base.extend<{ history: ReturnType<typeof historyFixture> }>({
  history: async ({}, use) => {
    const directory = await mkdtemp(join(tmpdir(), 'syncwrite-history-'));
    const runtime = createServer({ authentication: false, port: 0, dataDirectory: directory, quiet: true, stopOnSignals: false });
    try {
      runtime.server.configure({ debounce: 20, maxDebounce: 50, unloadImmediately: false });
      await runtime.server.listen();
      await use(historyFixture(runtime, directory));
    } finally {
      await runtime.server.destroy();
      await rm(directory, { recursive: true, force: true });
    }
  },
  context: async ({ context, history }, use) => {
    await history.attach(context);
    await use(context);
  },
});
