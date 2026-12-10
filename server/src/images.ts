import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import { join } from 'node:path';
import { IMAGE_PATH, MAX_IMAGE_BYTES } from '../../shared/images';
import { RequestError } from './security';

const TYPES = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' } as const;
type Extension = keyof typeof TYPES;

function imageExtension(bytes: Buffer): Extension | null {
  if (bytes.length >= 24 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) && bytes.toString('ascii', 12, 16) === 'IHDR') return 'png';
  if (bytes.length >= 4 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'jpg';
  if (bytes.length >= 13 && /^GIF8[79]a$/.test(bytes.toString('ascii', 0, 6))) return 'gif';
  if (bytes.length >= 16 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

export async function readImageBody(request: IncomingMessage): Promise<Buffer> {
  if (request.headers['content-encoding']) throw new RequestError(415, 'unsupported-image');
  if (Number(request.headers['content-length']) > MAX_IMAGE_BYTES) throw new RequestError(413, 'image-too-large');
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    request.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_IMAGE_BYTES) { reject(new RequestError(413, 'image-too-large')); return; }
      chunks.push(chunk);
    });
    request.on('error', reject);
    request.on('aborted', () => reject(new RequestError(400, 'request-aborted')));
    request.on('end', () => { if (size <= MAX_IMAGE_BYTES) resolve(Buffer.concat(chunks)); });
  });
}

/** Immutable attachments: snapshots and restores keep referencing the original bytes. */
export class FileImageStore {
  private readonly pending = new Map<string, Promise<unknown>>();
  constructor(private readonly directory: string) {}

  async store(docId: string, bytes: Buffer, contentType: string): Promise<string> {
    if (bytes.length > MAX_IMAGE_BYTES) throw new RequestError(413, 'image-too-large');
    const extension = imageExtension(bytes);
    if (!extension || TYPES[extension] !== contentType) throw new RequestError(415, 'unsupported-image');
    const documentHash = createHash('sha256').update(docId).digest('hex');
    const filename = `${createHash('sha256').update(bytes).digest('hex')}.${extension}`;
    const previous = this.pending.get(documentHash);
    const write = (async () => {
      await previous?.catch(() => undefined);
      const directory = join(this.directory, documentHash);
      await mkdir(directory, { recursive: true });
      const files = await readdir(directory);
      if (!files.includes(filename)) {
        const sizes = await Promise.all(files.map(async (name) => (await stat(join(directory, name))).size));
        if (files.length >= 100 || sizes.reduce((sum, size) => sum + size, 0) + bytes.length > 50 * 1024 * 1024) {
          throw new RequestError(413, 'document-image-limit');
        }
        const temporary = join(directory, `${randomUUID()}.tmp`);
        try {
          await writeFile(temporary, bytes);
          await rename(temporary, join(directory, filename));
        } finally { await rm(temporary, { force: true }); }
      }
      return `/api/images/${documentHash}/${filename}`;
    })();
    this.pending.set(documentHash, write);
    try { return await write; }
    finally { if (this.pending.get(documentHash) === write) this.pending.delete(documentHash); }
  }

  async load(path: string): Promise<{ bytes: Buffer; contentType: string }> {
    const match = IMAGE_PATH.exec(path);
    if (!match) throw new RequestError(404, 'image-not-found');
    try {
      return { bytes: await readFile(join(this.directory, ...path.slice('/api/images/'.length).split('/'))), contentType: TYPES[match[1] as Extension] };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new RequestError(404, 'image-not-found');
      throw error;
    }
  }
}
