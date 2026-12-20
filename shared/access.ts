export type Role = 'owner' | 'editor' | 'commenter' | 'viewer';
export type SharedRole = Exclude<Role, 'owner'>;
export interface Account {
  id: string;
  email: string;
  name: string;
}
export interface DocumentAccess {
  role: Role;
  owner?: Account;
  legacyDrafts?: boolean;
  collaborators?: { account: Account; role: SharedRole }[];
  invitations?: { email: string; role: SharedRole; expires: number }[];
  invitationToken?: string;
  linkRole?: SharedRole | null;
}
export const canEdit = (role: Role) => role === 'owner' || role === 'editor';
export const canComment = (role: Role) => role !== 'viewer';
export const isSharedRole = (value: unknown): value is SharedRole =>
  value === 'editor' || value === 'commenter' || value === 'viewer';
