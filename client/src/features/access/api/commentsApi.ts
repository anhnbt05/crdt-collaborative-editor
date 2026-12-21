import { accessRequest, AccessError } from '../../../shared/access/session';
import { httpClient } from '../../../shared/http/httpClient';
import type { CursorPage, DocumentComment } from '../../../../../shared/workspace';

export async function getComments(
  doc: string,
  cursor: string | undefined,
  signal: AbortSignal,
): Promise<CursorPage<DocumentComment>> {
  const response = await httpClient('/api/documents/comments', {
    signal,
    searchParams: { doc, limit: 50, ...(cursor ? { cursor } : {}) },
  });
  const value = (await response.json()) as
    | (CursorPage<DocumentComment> & { error?: string })
    | DocumentComment[];
  if (!response.ok)
    throw new AccessError(
      response.status,
      (!Array.isArray(value) && value.error) || 'request-failed',
    );
  return Array.isArray(value) ? { items: value, nextCursor: null } : value;
}
export const postComment = (doc: string, text: string) =>
  accessRequest(`documents/comments?doc=${encodeURIComponent(doc)}`, { text });
