import { accessRequest, AccessError } from '../../../shared/access/session';
import { httpClient } from '../../../shared/http/httpClient';
import { IMAGE_TYPES, MAX_IMAGE_BYTES } from '../../../../../shared/images';
import type {
  PersonalWorkspace,
  WorkspaceOverview,
  WorkspaceDocument,
  WorkspaceDocumentQuery,
  CursorPage,
} from '../../../../../shared/workspace';

export async function getWorkspace(signal: AbortSignal): Promise<WorkspaceOverview> {
  const response = await httpClient('/api/workspace', {
    signal,
    searchParams: { includeDocuments: 'false' },
  });
  const result = (await response.json()) as WorkspaceOverview & { error?: string };
  if (!response.ok) throw new AccessError(response.status, result.error || 'request-failed');
  return result as WorkspaceOverview;
}
export async function getWorkspaceDocuments(
  query: WorkspaceDocumentQuery,
  signal: AbortSignal,
): Promise<CursorPage<WorkspaceDocument>> {
  const response = await httpClient('/api/workspace/documents', {
    signal,
    searchParams: {
      section: query.section,
      sort: query.sort,
      search: query.search,
      limit: query.limit,
      ...(query.cursor ? { cursor: query.cursor } : {}),
    },
  });
  const result = (await response.json()) as CursorPage<WorkspaceDocument> & { error?: string };
  if (!response.ok) throw new AccessError(response.status, result.error || 'request-failed');
  return result;
}
export const saveWorkspace = (workspace: PersonalWorkspace) =>
  accessRequest<PersonalWorkspace>('workspace', workspace);
export const answerInvitation = (id: string, accept: boolean) =>
  accessRequest('workspace/invitations', { id, accept });
export const renameDocument = (id: string, title: string) =>
  accessRequest(`documents/${encodeURIComponent(id)}/title`, { title });
export async function removeDocument(id: string) {
  const response = await httpClient(`/api/documents/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    json: { confirmation: id },
  });
  const result = (await response.json()) as { error?: string };
  if (!response.ok) throw new AccessError(response.status, result.error || 'request-failed');
}
export function validateBackgroundFile(file: File): void {
  if (
    file.size > MAX_IMAGE_BYTES ||
    !IMAGE_TYPES.some(type => type === file.type)
  )
    throw new AccessError(400, 'invalid-background');
}
export async function uploadBackground(file: File, signal?: AbortSignal): Promise<string> {
  validateBackgroundFile(file);
  const response = await httpClient('/api/workspace/background', {
    method: 'POST',
    body: file,
    signal,
    timeout: 60_000,
    headers: { 'Content-Type': file.type },
  });
  const result = (await response.json().catch(() => ({}))) as { error?: string; src?: string };
  if (!response.ok) throw new AccessError(response.status, result.error || 'request-failed');
  if (typeof result.src !== 'string') throw new AccessError(502, 'request-failed');
  return result.src;
}
