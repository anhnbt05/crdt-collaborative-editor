export type Role = 'owner' | 'editor' | 'commenter' | 'viewer';
export type SharedRole = Exclude<Role, 'owner'>;
export type SystemRole = 'user' | 'admin';
export interface Account {
  id: string;
  email: string;
  name: string;
  systemRole?: SystemRole;
  username?: string | null;
}
export interface AuthFeatures {
  ai?: boolean;
  managedAuth: boolean;
  google: boolean;
  email: boolean;
  workspace: boolean;
  publicDemo?: boolean;
}
export interface DocumentAccess {
  role: Role;
  owner?: Account;
  legacyDrafts?: boolean;
  collaborators?: { account: Account; role: SharedRole }[];
  invitations?: {
    email: string;
    role: SharedRole;
    expires: number;
    delivery?: 'pending' | 'sending' | 'sent' | 'failed' | 'disabled';
  }[];
  invitationToken?: string;
  invitationNotification?: 'queued' | 'disabled';
  linkRole?: SharedRole | null;
}
export const canEdit = (role: Role) => role === 'owner' || role === 'editor';
export const canComment = (role: Role) => role !== 'viewer';
export const isSharedRole = (value: unknown): value is SharedRole =>
  value === 'editor' || value === 'commenter' || value === 'viewer';

export const strongestSharedRole = (
  ...grants: (SharedRole | null | undefined)[]
): SharedRole | null =>
  (['editor', 'commenter', 'viewer'] as const).find((role) => grants.includes(role)) ?? null;

export function roleAllows(role: Role, action: 'read' | 'edit' | 'comment' | 'owner'): boolean {
  return (
    action === 'read' ||
    (action === 'edit' && canEdit(role)) ||
    (action === 'comment' && canComment(role)) ||
    (action === 'owner' && role === 'owner')
  );
}
