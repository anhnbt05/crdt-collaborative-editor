import { sql } from 'drizzle-orm';
import type { CommentQuery, CursorPage, DocumentComment } from '../../../../shared/workspace';
import type { Database } from '../database/connection';
import { decodeCursor, encodeCursor } from '../../domain/pagination';

export async function commentPage(
  db: Database,
  documentId: string,
  query: CommentQuery,
): Promise<CursorPage<DocumentComment>> {
  const context = `comments:${documentId}`;
  const cursor = decodeCursor(query.cursor, context, true);
  const result =
    await db.execute(sql`select id, author, author_user_id, text, created_at, created_at::text as cursor_position
    from syncwrite.comments where document_id=${documentId}
    and ${cursor ? sql`(created_at, id) < (${cursor.position}::timestamptz, ${cursor.id})` : sql`true`}
    order by created_at desc, id desc limit ${query.limit + 1}`);
  const rows = result.rows.slice(0, query.limit);
  const last = rows.at(-1);
  return {
    items: [...rows]
      .reverse()
      .map((row) => ({
        id: row.id as string,
        author: row.author as string,
        authorUserId: row.author_user_id as string | null,
        text: row.text as string,
        createdAt: new Date(row.created_at as string | Date).getTime(),
      })),
    nextCursor:
      result.rows.length > query.limit && last
        ? encodeCursor(context, last.cursor_position as string, last.id as string)
        : null,
  };
}
