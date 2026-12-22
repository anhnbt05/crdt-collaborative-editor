import type {
  PersonalWorkspace,
  WorkspaceOverview,
  WorkspaceDocument,
  WorkspaceDocumentQuery,
  CursorPage,
} from '../../../../shared/workspace';
import type { AccountReader } from './access';

/** Session and permission operations needed by the personal workspace adapter. */
export interface WorkspaceAccess extends AccountReader {
  invalidate(): void;
  retire(storageKey: string): Promise<void>;
}

export interface WorkspaceService {
  preferences(token: string): Promise<PersonalWorkspace>;
  overview(token: string, includeDocuments?: boolean): Promise<WorkspaceOverview>;
  documents(token: string, query: WorkspaceDocumentQuery): Promise<CursorPage<WorkspaceDocument>>;
  update(token: string, body: Record<string, unknown>): Promise<PersonalWorkspace>;
  acceptInvitation(token: string, id: string, accept: boolean): Promise<void>;
  readNotifications(token: string): Promise<void>;
  deleted(documentId: string): Promise<void>;
  syncDocument(documentId: string, title: string): Promise<void>;
  workspaceId(token: string): Promise<string>;
}
