import { RequestError } from './requestError';
import type { WorkspaceDocumentQuery, CommentQuery } from '../../../shared/workspace';

const invalid = () => new RequestError(400, 'invalid-pagination');
function limitOf(value: string | null, fallback: number) {
  if (value === null) return fallback;
  if (!/^\d+$/.test(value)) throw invalid();
  const limit = Number(value);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw invalid();
  return limit;
}
export function workspaceQuery(params: URLSearchParams): WorkspaceDocumentQuery {
  const section = params.get('section') || 'all';
  const sort = params.get('sort') || 'recent';
  const search = (params.get('search') || '').trim();
  if (
    !['mine', 'shared', 'all'].includes(section) ||
    !['recent', 'name'].includes(sort) ||
    search.length > 200
  )
    throw invalid();
  return {
    section: section as WorkspaceDocumentQuery['section'],
    sort: sort as WorkspaceDocumentQuery['sort'],
    search,
    limit: limitOf(params.get('limit'), 20),
    cursor: params.get('cursor') || undefined,
  };
}
export const commentQuery = (params: URLSearchParams): CommentQuery => ({
  limit: limitOf(params.get('limit'), 50),
  cursor: params.get('cursor') || undefined,
});
export function encodeCursor(context: string, position: string, id: string) {
  return Buffer.from(JSON.stringify({ v: 1, context, position, id })).toString('base64url');
}
export function decodeCursor(cursor: string | undefined, context: string, timestamp: boolean) {
  if (!cursor) return null;
  if (cursor.length > 4096 || !/^[A-Za-z0-9_-]+$/.test(cursor)) throw invalid();
  try {
    const value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (
      value.v !== 1 ||
      value.context !== context ||
      typeof value.id !== 'string' ||
      !value.id ||
      value.id.length > 512 ||
      typeof value.position !== 'string' ||
      value.position.length > 600 ||
      (timestamp && !Number.isFinite(Date.parse(value.position)))
    )
      throw invalid();
    return value as { position: string; id: string };
  } catch {
    throw invalid();
  }
}
export const literalSearch = (value: string) => `%${value.replace(/[\\%_]/g, '\\$&')}%`;
