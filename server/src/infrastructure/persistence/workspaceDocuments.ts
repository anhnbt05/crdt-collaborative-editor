import { sql } from 'drizzle-orm';
import type { Database } from '../database/connection';
import type {
  CursorPage,
  WorkspaceDocument,
  WorkspaceDocumentQuery,
} from '../../../../shared/workspace';
import { strongestSharedRole, type SharedRole } from '../../../../shared/access';
import { decodeCursor, encodeCursor, literalSearch } from '../../domain/pagination';

/** Independent owned/shared branches let Postgres use each access path's indexes. */
export async function workspaceDocuments(
  db: Pick<Database, 'execute'>,
  userId: string,
  query: WorkspaceDocumentQuery,
): Promise<CursorPage<WorkspaceDocument>> {
  const context = JSON.stringify([userId, query.section, query.sort, query.search]);
  const cursor = decodeCursor(query.cursor, context, query.sort === 'recent');
  const owned = sql`select d.id, d.owner_id, d.title, d.updated_at, d.link_role,
    u.name as owner_name, null::text as member_role
    from syncwrite.documents d join syncwrite.users u on u.id=d.owner_id
    where d.owner_id=${userId} and d.deleted_at is null`;
  const shared = sql`select d.id, d.owner_id, d.title, d.updated_at, d.link_role,
    u.name as owner_name, m.role as member_role
    from syncwrite.document_members m join syncwrite.documents d on d.id=m.document_id
    join syncwrite.users u on u.id=d.owner_id
    where m.user_id=${userId} and d.owner_id<>${userId} and d.deleted_at is null`;
  const source =
    query.section === 'mine'
      ? owned
      : query.section === 'shared'
        ? shared
        : sql`${owned} union all ${shared}`;
  const position =
    query.sort === 'recent' ? sql`selected.updated_at::text` : sql`lower(selected.title)`;
  const after = !cursor
    ? sql`true`
    : query.sort === 'recent'
      ? sql`(selected.updated_at, selected.id) < (${cursor.position}::timestamptz, ${cursor.id})`
      : sql`(lower(selected.title), selected.id) > (${cursor.position}, ${cursor.id})`;
  const order =
    query.sort === 'recent'
      ? sql`selected.updated_at desc nulls last, selected.id desc nulls last`
      : sql`lower(selected.title), selected.id`;
  const result =
    await db.execute(sql`select selected.*, ${position} as cursor_position from (${source}) selected
    where ${query.search ? sql`selected.title ilike ${literalSearch(query.search)}` : sql`true`} and ${after}
    order by ${order} limit ${query.limit + 1}`);
  const rows = result.rows.slice(0, query.limit);
  const last = rows.at(-1);
  return {
    items: rows.map((row) => ({
      id: row.id as string,
      title: row.title as string,
      ownerName: row.owner_name as string,
      role:
        row.owner_id === userId
          ? 'owner'
          : strongestSharedRole(
              row.member_role as SharedRole | null,
              row.link_role as SharedRole | null,
            )!,
      updatedAt: new Date(row.updated_at as string | Date).getTime(),
    })),
    nextCursor:
      result.rows.length > query.limit && last
        ? encodeCursor(context, last.cursor_position as string, last.id as string)
        : null,
  };
}
