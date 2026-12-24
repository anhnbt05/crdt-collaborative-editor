import { createHash } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { IMAGE_PATH, MAX_DOCUMENT_IMAGES, MAX_DOCUMENT_IMAGE_BYTES } from '../../../../shared/images';
import type { ImageStore, StoredImage } from '../../application/ports/imageStore';
import { ImageStorageError } from '../../domain/imageErrors';
import type { Database } from '../database/connection';
import { workspaceBackgroundImages as images, workspaces } from '../database/schema';
import { documentStorageKey } from './documentStorageKey';
import { validatedImage } from './imageFormat';

export class PostgresWorkspaceBackgrounds implements ImageStore {
  constructor(private readonly db: Database, private readonly legacy?: ImageStore) {}

  async store(workspaceId: string, input: Uint8Array, contentType: string): Promise<string> {
    const { bytes, extension } = validatedImage(input, contentType);
    const storageKey = documentStorageKey(workspaceId);
    const filename = `${createHash('sha256').update(bytes).digest('hex')}.${extension}`;
    await this.db.transaction(async tx => {
      const [workspace] = await tx.select({ id: workspaces.id }).from(workspaces)
        .where(eq(workspaces.id, workspaceId)).for('update');
      if (!workspace) throw new ImageStorageError('image-not-found');
      const [existing] = await tx.select({ filename: images.filename }).from(images)
        .where(and(eq(images.storageKey, storageKey), eq(images.filename, filename)));
      if (existing) return;
      const [usage] = await tx.select({
        count: sql<number>`count(*)::int`,
        size: sql<number>`coalesce(sum(octet_length(${images.bytes})), 0)::int`,
      }).from(images).where(eq(images.workspaceId, workspaceId));
      if (usage.count >= MAX_DOCUMENT_IMAGES || usage.size + bytes.length > MAX_DOCUMENT_IMAGE_BYTES)
        throw new ImageStorageError('document-image-limit');
      await tx.insert(images).values({ workspaceId, storageKey, filename, contentType, bytes });
    });
    return `/api/images/${storageKey}/${filename}`;
  }

  async load(path: string): Promise<StoredImage> {
    if (!IMAGE_PATH.test(path)) throw new ImageStorageError('image-not-found');
    const [storageKey, filename] = path.slice('/api/images/'.length).split('/');
    const [image] = await this.db.select({ bytes: images.bytes, contentType: images.contentType })
      .from(images).where(and(eq(images.storageKey, storageKey), eq(images.filename, filename)));
    if (image) return image;
    if (!this.legacy) throw new ImageStorageError('image-not-found');
    const legacy = await this.legacy.load(path);
    const source = path.replace('/api/images/', '/api/workspace/background/');
    const [workspace] = await this.db.select({ id: workspaces.id }).from(workspaces)
      .where(eq(workspaces.backgroundImage, source)).limit(1);
    if (workspace) await this.store(workspace.id, legacy.bytes, legacy.contentType);
    return legacy;
  }
}
