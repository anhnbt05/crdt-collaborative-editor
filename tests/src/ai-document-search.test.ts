import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { searchTerms } from '../../server/src/domain/documentSearch';
import { PostgresDocumentSearch } from '../../server/src/infrastructure/ai/documentSearch';
import { connectDatabase } from '../../server/src/infrastructure/database/connection';
import { documentStorageKey } from '../../server/src/infrastructure/persistence/documentStorageKey';
import { PostgresAccessService } from '../../server/src/infrastructure/security/postgresAccess';
import { seedRichDocument } from './crdt-structure';

it('extracts unique lowercase words, treating composed and decomposed Vietnamese alike', () => {
  expect(searchTerms('Báo cáo, BÁO-CÁO v2!')).toEqual(['báo', 'cáo', 'v2']);
  expect(searchTerms('Báo cáo'.normalize('NFD'))).toEqual(['báo', 'cáo']);
  expect(searchTerms('?! \u0000')).toEqual([]);
});

describe.skipIf(!process.env.TEST_DATABASE_URL)('SQL document search index', () => {
  let connection: ReturnType<typeof connectDatabase>;
  const owner = randomUUID();
  const peer = randomUUID();
  const outsider = randomUUID();
  const workspace = randomUUID();
  const contents = new Map<string, Uint8Array>();
  const load = vi.fn(async (id: string) => contents.get(id));
  const query = (text: string, values: unknown[] = []) => connection.pool.query(text, values);
  const state = (text: string) => {
    const document = new Y.Doc();
    seedRichDocument(document, [{ text }]);
    const update = Y.encodeStateAsUpdate(document);
    document.destroy();
    return update;
  };
  /** `age` is in days, so a larger value is further from the most recent page. */
  async function add(text: string, { title = 'Ghi chú', age = 0 } = {}) {
    const id = randomUUID();
    contents.set(id, state(text));
    await query(
      `insert into syncwrite.documents(id,storage_key,owner_id,workspace_id,title,updated_at)
        values ($1,$2,$3,$4,$5,now()-make_interval(days=>$6))`,
      [id, documentStorageKey(id), owner, workspace, title, age],
    );
    return id;
  }
  async function edit(id: string, text: string) {
    contents.set(id, state(text));
    await query('update syncwrite.documents set updated_at=clock_timestamp() where id=$1', [id]);
  }
  const search = (user: string, text: string, budget?: number) =>
    new PostgresDocumentSearch(connection.db, load, budget).search(user, text);
  const indexed = async (id: string) =>
    (await query('select terms from syncwrite.document_search where document_id=$1', [id])).rows;

  beforeAll(async () => {
    connection = connectDatabase(process.env.TEST_DATABASE_URL!);
    for (const id of [owner, peer, outsider])
      await query(
        'insert into syncwrite.users(id,name,email,email_verified) values ($1,$1,$2,true)',
        [id, `search-${id}@syncwrite.invalid`],
      );
    await query('insert into syncwrite.workspaces(id,owner_id,name) values ($1,$2,$3)', [
      workspace,
      owner,
      'Search',
    ]);
  });
  beforeEach(async () => {
    await query('delete from syncwrite.documents where owner_id=$1', [owner]);
    contents.clear();
    load.mockClear();
  });
  afterAll(async () => {
    await query('delete from syncwrite.documents where owner_id=$1', [owner]);
    await query('delete from syncwrite.users where id=any($1::text[])', [[owner, peer, outsider]]);
    await connection.pool.end();
  });

  it('finds content and titles outside the 20 most recent documents', async () => {
    for (let index = 0; index < 25; index++) await add('nội dung khác', { age: index });
    const body = await add('Deadline nộp báo cáo là thứ sáu', { age: 40 });
    const titled = await add('trống', { title: 'Kế hoạch Marketing', age: 41 });
    expect(await search(owner, 'deadline báo cáo')).toEqual({
      document_ids: [body],
      has_more: false,
      incomplete: false,
    });
    expect((await search(owner, 'MARKETING')).document_ids).toEqual([titled]);
  });

  it('ranks a rare word above documents that only share common words', async () => {
    for (let index = 0; index < 12; index++) await add('báo cáo là khi nào');
    const rare = await add('deadline là thứ sáu', { age: 9 });
    const result = await search(owner, 'deadline báo cáo là khi nào');
    expect(result.document_ids).toHaveLength(10);
    expect(result.document_ids).toContain(rare);
    expect(result.has_more).toBe(true);
  });

  it('reindexes only documents changed since the previous search', async () => {
    const changed = await add('phiên bản cũ');
    await add('không đổi');
    await search(owner, 'cũ');
    load.mockClear();
    await edit(changed, 'phiên bản mới');
    expect((await search(owner, 'mới')).document_ids).toEqual([changed]);
    expect(load.mock.calls).toEqual([[changed]]);
    expect((await search(owner, 'cũ')).document_ids).toEqual([]);
  });

  it('limits results to current access and never reads documents of other accounts', async () => {
    const id = await add('bí mật dự án');
    await query('insert into syncwrite.document_members values ($1,$2,$3)', [id, peer, 'viewer']);
    expect((await search(outsider, 'mật')).document_ids).toEqual([]);
    expect(load).not.toHaveBeenCalled();
    expect((await search(peer, 'mật')).document_ids).toEqual([id]);
    expect((await search(outsider, 'mật')).document_ids).toEqual([]);
    await query('delete from syncwrite.document_members where document_id=$1', [id]);
    expect((await search(peer, 'mật')).document_ids).toEqual([]);
  });

  it('erases indexed words when a document is deleted, even if indexing was in progress', async () => {
    const access = new PostgresAccessService(
      connection.db,
      {} as ConstructorParameters<typeof PostgresAccessService>[1],
      () => {},
    );
    const id = await add('nội dung nhạy cảm');
    await search(owner, 'nhạy');
    expect(await indexed(id)).toHaveLength(1);
    await access.retire(documentStorageKey(id));
    expect(await indexed(id)).toEqual([]);

    const racing = await add('nội dung nhạy cảm');
    load.mockImplementationOnce(async (name) => {
      await access.retire(documentStorageKey(name));
      return contents.get(name);
    });
    expect((await search(owner, 'nhạy')).document_ids).toEqual([]);
    expect(await indexed(racing)).toEqual([]);
  });

  it('reports incomplete coverage for unreadable documents and an exhausted time budget', async () => {
    const readable = await add('từ khóa', { age: 1 });
    await add('từ khóa');
    load.mockRejectedValueOnce(new Error('corrupt'));
    expect(await search(owner, 'khóa')).toEqual({
      document_ids: [readable],
      has_more: false,
      incomplete: true,
    });
    await edit(readable, 'từ khóa');
    expect((await search(owner, 'khóa', 0)).incomplete).toBe(true);
    expect((await search(owner, 'khóa')).incomplete).toBe(false);
  });

  it('does not offer documents above the assistant reading limit', async () => {
    await add(`khổnglồ ${'a '.repeat(50_001)}`);
    expect(await search(owner, 'khổnglồ')).toMatchObject({ document_ids: [], incomplete: false });
  });
});
