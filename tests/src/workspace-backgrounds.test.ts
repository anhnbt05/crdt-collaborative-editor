import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectDatabase } from '../../server/src/infrastructure/database/connection';
import { user, workspaces } from '../../server/src/infrastructure/database/schema';
import { PostgresWorkspaceBackgrounds } from '../../server/src/infrastructure/persistence/postgresWorkspaceBackgrounds';
import { FileImageStore } from '../../server/src/infrastructure/persistence/fileImageStore';
import { documentStorageKey } from '../../server/src/infrastructure/persistence/documentStorageKey';
import { MAX_IMAGE_BYTES } from '../../shared/images';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aHHsAAAAASUVORK5CYII=', 'base64');

describe.skipIf(!process.env.TEST_DATABASE_URL)('SQL workspace background storage', () => {
  let connection: ReturnType<typeof connectDatabase>;
  const owners: string[] = [];
  const directories: string[] = [];
  beforeAll(() => { connection = connectDatabase(process.env.TEST_DATABASE_URL!); });
  afterAll(async () => {
    if (!connection) return;
    try { await connection.pool.query('delete from syncwrite.users where id = any($1::text[])', [owners]); }
    finally {
      await connection.pool.end();
      for (const directory of directories) {
        if (!resolve(directory).startsWith(resolve(tmpdir()) + sep)) throw new Error('Unsafe cleanup path');
        await rm(directory, { recursive: true, force: true });
      }
    }
  });
  async function workspace() {
    const ownerId = randomUUID();
    const id = randomUUID();
    owners.push(ownerId);
    await connection.db.insert(user).values({ id: ownerId, name: 'Background fixture', email: `${ownerId}@syncwrite.invalid`, emailVerified: true });
    await connection.db.insert(workspaces).values({ id, ownerId, name: 'Background fixture' });
    return { id, ownerId };
  }

  it('deduplicates concurrent uploads and reads original bytes from a fresh store without any filesystem', async () => {
    const { id } = await workspace();
    const store = new PostgresWorkspaceBackgrounds(connection.db);
    const paths = await Promise.all(Array.from({ length: 6 }, () => store.store(id, png, 'image/png')));
    expect(new Set(paths).size).toBe(1);
    const loaded = await new PostgresWorkspaceBackgrounds(connection.db).load(paths[0]);
    expect(Buffer.from(loaded.bytes)).toEqual(png);
    expect(loaded.contentType).toBe('image/png');
    const result = await connection.pool.query('select count(*)::int as count from syncwrite.workspace_background_images where workspace_id=$1', [id]);
    expect(result.rows[0].count).toBe(1);
  });

  it('migrates an existing saved file on read and keeps it available without the old directory', async () => {
    const { id } = await workspace();
    const directory = await mkdtemp(join(tmpdir(), 'syncwrite-legacy-background-'));
    directories.push(directory);
    const legacy = new FileImageStore(directory);
    const path = await legacy.store(id, png, 'image/png');
    await connection.pool.query('update syncwrite.workspaces set background_image=$1 where id=$2', [path.replace('/api/images/', '/api/workspace/background/'), id]);
    expect(Buffer.from((await new PostgresWorkspaceBackgrounds(connection.db, legacy).load(path)).bytes)).toEqual(png);
    expect(Buffer.from((await new PostgresWorkspaceBackgrounds(connection.db).load(path)).bytes)).toEqual(png);
  });

  it('rejects invalid, oversized and missing images without storing a substitute', async () => {
    const { id } = await workspace();
    const store = new PostgresWorkspaceBackgrounds(connection.db);
    await expect(store.store(id, png, 'image/jpeg')).rejects.toThrow('unsupported-image');
    await expect(store.store(id, Buffer.alloc(MAX_IMAGE_BYTES + 1), 'image/png')).rejects.toThrow('image-too-large');
    await expect(store.load('/api/images/../../private.png')).rejects.toThrow('image-not-found');
    await expect(store.load(`/api/images/${documentStorageKey(id)}/${'0'.repeat(64)}.png`)).rejects.toThrow('image-not-found');
  });

  it('enforces the per-workspace image limit and deletes stored bytes with the workspace', async () => {
    const { id } = await workspace();
    await connection.pool.query(`insert into syncwrite.workspace_background_images(storage_key,filename,workspace_id,content_type,bytes)
      select $1,lpad(to_hex(g),64,'0')||'.png',$2,'image/png',$3 from generate_series(1,100) g`, [documentStorageKey(id), id, png]);
    await expect(new PostgresWorkspaceBackgrounds(connection.db).store(id, png, 'image/png')).rejects.toThrow('document-image-limit');
    await connection.pool.query('delete from syncwrite.workspaces where id=$1', [id]);
    const result = await connection.pool.query('select count(*)::int as count from syncwrite.workspace_background_images where workspace_id=$1', [id]);
    expect(result.rows[0].count).toBe(0);
  });
});
