import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { HocuspocusProvider } from '@hocuspocus/provider';
import * as Y from 'yjs';
import { createServer } from '../../server/src/bootstrap/createServer';
import { FileImageStore } from '../../server/src/infrastructure/persistence/fileImageStore';
import { renderHistoryPreview } from '../../server/src/infrastructure/collaboration/historyContent';
import { compareHistoryContent } from '../../server/src/infrastructure/collaboration/historyComparison';
import { restoreEditorContent } from '../../server/src/infrastructure/collaboration/restore';
import { CURRENT_CONTRACT, PREVIOUS_CONTRACT, contractParameters } from '../../shared/compatibility';
import { waitForSynced } from './benchmarks/runtime';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aHHsAAAAASUVORK5CYII=', 'base64');
const cleanup: Array<() => Promise<unknown> | void> = [];
afterEach(async () => { for (const close of cleanup.splice(0).reverse()) await close(); });

it('uploads bounded raster images, serves original bytes after restart and checks document contracts and restore generations', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'syncwrite-images-'));
  cleanup.push(() => rm(directory, { recursive: true, force: true }));
  const runtime = createServer({ authentication: false, port: 0, dataDirectory: directory, quiet: true, stopOnSignals: false });
  await runtime.server.listen();
  const document = new Y.Doc();
  const provider = new HocuspocusProvider({ url: runtime.server.webSocketURL, name: 'image-doc', document,
    parameters: { ...contractParameters(CURRENT_CONTRACT), restoreGeneration: 'new' }, broadcast: false, quiet: true, preserveConnection: false });
  cleanup.push(() => document.destroy());
  cleanup.push(() => runtime.server.destroy());
  cleanup.push(() => provider.destroy());
  await waitForSynced(provider);
  const parameters = new URLSearchParams({ doc: 'image-doc', ...contractParameters(CURRENT_CONTRACT), restoreGeneration: '0' });
  const post = (query = parameters, body: Buffer = png, type = 'image/png') => fetch(runtime.server.httpURL + '/api/images?' + query,
    { method: 'POST', headers: { 'Content-Type': type }, body: new Uint8Array(body).buffer });
  const uploaded = await post();
  expect(uploaded.status).toBe(201);
  const { src } = await uploaded.json() as { src: string };
  expect(src).toMatch(/^\/api\/images\/[a-f0-9]{64}\/[a-f0-9]{64}\.png$/);
  expect(await (await post()).json()).toEqual({ src });
  const image = await fetch(runtime.server.httpURL + src);
  expect(image.headers.get('content-type')).toBe('image/png');
  expect(image.headers.get('x-content-type-options')).toBe('nosniff');
  expect(image.headers.get('x-robots-tag')).toBe('noindex, nofollow');
  expect(Buffer.from(await image.arrayBuffer())).toEqual(png);
  expect((await post(parameters, Buffer.from('<svg onload="alert(1)"></svg>'), 'image/svg+xml')).status).toBe(415);
  expect((await post(parameters, png, 'image/jpeg')).status).toBe(415);
  expect((await post(parameters, Buffer.alloc(5 * 1024 * 1024 + 1))).status).toBe(413);
  expect((await post(new URLSearchParams({ ...Object.fromEntries(parameters), restoreGeneration: '999' }))).status).toBe(409);
  expect((await post(new URLSearchParams({ ...Object.fromEntries(parameters), ...contractParameters(PREVIOUS_CONTRACT) }))).status).toBe(409);
  expect((await post(new URLSearchParams({ ...Object.fromEntries(parameters), doc: 'not-open' }))).status).toBe(409);
  expect((await fetch(runtime.server.httpURL + '/api/images/invalid/path.png')).status).toBe(404);
  expect((await fetch(runtime.server.httpURL + src, { headers: { Origin: 'https://foreign.example' } })).status).toBe(403);
  // Reopen the filesystem store independently, as after a process restart.
  expect((await new FileImageStore(join(directory, 'images')).load(src)).bytes).toEqual(png);
});

it('serializes concurrent uploads, deduplicates content and enforces the attachment count per document', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'syncwrite-image-quota-'));
  cleanup.push(() => rm(directory, { recursive: true, force: true }));
  const images = new FileImageStore(directory);
  const paths = await Promise.all(Array.from({ length: 100 }, (_, index) => images.store('doc', Buffer.concat([png, Buffer.from([index])]), 'image/png')));
  expect(new Set(paths).size).toBe(100);
  await expect(images.store('doc', Buffer.concat([png, Buffer.from([100])]), 'image/png')).rejects.toMatchObject({ reason: 'document-image-limit' });
  expect(await images.store('doc', Buffer.concat([png, Buffer.from([0])]), 'image/png')).toBe(paths[0]);
  const [folder] = await readdir(directory);
  expect(await readdir(join(directory, folder))).toHaveLength(100);
});

it('preserves images in previews, comparison and restore while escaping alt text and refusing foreign sources', () => {
  const before = new Y.Doc();
  const after = new Y.Doc();
  cleanup.push(() => before.destroy());
  cleanup.push(() => after.destroy());
  const src = '/api/images/' + 'a'.repeat(64) + '/' + 'b'.repeat(64) + '.png';
  const image = new Y.XmlElement('image');
  image.setAttribute('src', src);
  image.setAttribute('width', '320');
  image.setAttribute('textAlign', 'right');
  image.setAttribute('alt', '<img onerror="alert(1)">');
  after.getXmlFragment('default').insert(0, [image]);
  const snapshot = Y.encodeStateAsUpdate(after);
  const preview = renderHistoryPreview(snapshot);
  expect(preview.html).toContain(`src="${src}"`);
  expect(preview.html).toContain('width="320"');
  expect(preview.html).toContain('data-align="right"');
  expect(preview.html).toContain('&lt;img onerror=&quot;alert(1)&quot;&gt;');
  expect(compareHistoryContent(Y.encodeStateAsUpdate(before), snapshot).html).toContain('data-change="added"');
  expect(compareHistoryContent(snapshot, snapshot).hasChanges).toBe(false);
  restoreEditorContent(before, snapshot);
  expect(renderHistoryPreview(Y.encodeStateAsUpdate(before))).toEqual(preview);
  image.setAttribute('width', '300" onload="alert(1)');
  image.setAttribute('textAlign', 'center" onload="alert(1)');
  expect(renderHistoryPreview(Y.encodeStateAsUpdate(after)).html).toContain('data-align="left"');
  expect(renderHistoryPreview(Y.encodeStateAsUpdate(after)).html).not.toContain('width=');
  image.setAttribute('src', 'https://foreign.example/tracker.png');
  expect(renderHistoryPreview(Y.encodeStateAsUpdate(after)).html).toBe('');
});
