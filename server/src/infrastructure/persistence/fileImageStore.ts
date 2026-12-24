import { documentStorageKey } from './documentStorageKey';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { IMAGE_PATH, MAX_DOCUMENT_IMAGES, MAX_DOCUMENT_IMAGE_BYTES } from '../../../../shared/images';
import { imageContentTypes, validatedImage, type ImageExtension } from './imageFormat';

import type { ImageStore, StoredImage } from '../../application/ports/imageStore';
import { ImageStorageError } from '../../domain/imageErrors';

/** Immutable attachments: snapshots and restores keep referencing the original bytes. */
export class FileImageStore implements ImageStore {
  private readonly pending = new Map<string, Promise<unknown>>();
  constructor(private readonly directory: string) {}

  async store(docId: string, input: Uint8Array, contentType: string): Promise<string> {
    const { bytes, extension } = validatedImage(input, contentType);
    const documentHash = documentStorageKey(docId);
    const filename = `${createHash('sha256').update(bytes).digest('hex')}.${extension}`;
    const previous = this.pending.get(documentHash);
    const write = (async () => {
      await previous?.catch(() => undefined);
      const directory = join(this.directory, documentHash);
      await mkdir(directory, { recursive: true });
      const files = await readdir(directory);
      if (!files.includes(filename)) {
        const sizes = await Promise.all(files.map(async (name) => (await stat(join(directory, name))).size));
        if (
          files.length >= MAX_DOCUMENT_IMAGES ||
          sizes.reduce((sum, size) => sum + size, 0) + bytes.length > MAX_DOCUMENT_IMAGE_BYTES
        ) {
          throw new ImageStorageError('document-image-limit');
        }
        const temporary = join(directory, `${randomUUID()}.tmp`);
        try {
          await writeFile(temporary, bytes);
          await rename(temporary, join(directory, filename));
        } finally {
          await rm(temporary, { force: true });
        }
      }
      return `/api/images/${documentHash}/${filename}`;
    })();
    this.pending.set(documentHash, write);
    try {
      return await write;
    } finally {
      if (this.pending.get(documentHash) === write) this.pending.delete(documentHash);
    }
  }

  async load(path: string): Promise<StoredImage> {
    const match = IMAGE_PATH.exec(path);
    if (!match) throw new ImageStorageError('image-not-found');
    try {
      return {
        bytes: await readFile(join(this.directory, ...path.slice('/api/images/'.length).split('/'))),
        contentType: imageContentTypes[match[1] as ImageExtension],
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new ImageStorageError('image-not-found');
      throw error;
    }
  }

  async removeStorageKey(storageKey: string): Promise<void> {
    if (!/^[a-f0-9]{64}$/.test(storageKey)) throw new Error('Invalid storage key');
    const root = resolve(this.directory);
    const target = resolve(root, storageKey);
    if (!target.startsWith(root + sep)) throw new Error('Invalid image directory');
    await this.pending.get(storageKey)?.catch(() => undefined);
    await rm(target, { recursive: true, force: true });
  }
}
