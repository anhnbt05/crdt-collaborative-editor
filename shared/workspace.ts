import type { Role } from './access';

export const BACKGROUNDS = ['default', 'linen', 'sage', 'lavender', 'ocean', 'peach'] as const;
export type Background = (typeof BACKGROUNDS)[number];
export interface PersonalWorkspace {
  id: string;
  name: string;
  theme: string;
  background: Background;
  backgroundImage: string | null;
  revision: number;
}
export interface WorkspaceDocument {
  id: string;
  title: string;
  role: Role;
  updatedAt: number;
  ownerName: string;
}
export interface WorkspaceNotification {
  id: string;
  title: string;
  documentId: string;
  createdAt: number;
  read: boolean;
}
export interface WorkspaceInvitation {
  id: string;
  documentId: string;
  title: string;
  sender: string;
  role: Exclude<Role, 'owner'>;
  expires: number;
}
export interface WorkspaceOverview {
  workspace: PersonalWorkspace;
  documents: WorkspaceDocument[];
  invitations: WorkspaceInvitation[];
  notifications: WorkspaceNotification[];
}
export interface CursorPage<T> {
  items: T[];
  nextCursor: string | null;
}
export interface WorkspaceDocumentQuery {
  section: 'mine' | 'shared' | 'all';
  search: string;
  sort: 'recent' | 'name';
  limit: number;
  cursor?: string;
}
export interface DocumentComment {
  id: string;
  author: string;
  authorUserId?: string | null;
  text: string;
  createdAt: number;
}
export interface CommentQuery {
  limit: number;
  cursor?: string;
}
