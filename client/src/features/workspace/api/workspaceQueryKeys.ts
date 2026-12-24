import type { WorkspaceDocumentQuery } from '../../../../../shared/workspace';

export const workspaceQueryKeys = {
  overview: (userId: string) => ['workspace', userId] as const,
  documents: (userId: string, query: WorkspaceDocumentQuery) =>
    [...workspaceQueryKeys.overview(userId), 'documents', query] as const,
};
