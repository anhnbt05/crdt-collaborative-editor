import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { VerifiedIdentity } from './auth';

export type DocumentRole = 'owner' | 'editor' | 'viewer';
export type DocumentAction = 'read' | 'write' | 'manage';

export interface DocumentMember {
  issuer: string;
  subject: string;
  email?: string;
  displayName?: string;
  role: DocumentRole;
}

export interface PendingInvitation {
  email: string;
  role: Exclude<DocumentRole, 'owner'>;
  createdAt: number;
}

export class DocumentAccessError extends Error {
  constructor(readonly reason: string, readonly status = 409) {
    super(reason);
  }
}

interface DocumentRecord {
  members: Record<string, DocumentMember>;
  invitations: PendingInvitation[];
}

interface AccessState {
  documents: Record<string, DocumentRecord>;
  identities: Record<string, VerifiedIdentity>;
}

export function principalKey(identity: Pick<VerifiedIdentity, 'issuer' | 'subject'>): string {
  return `${identity.issuer}\u0000${identity.subject}`;
}

function member(identity: VerifiedIdentity, role: DocumentRole): DocumentMember {
  return { ...identity, role };
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export class FileDocumentAccessStore {
  private readonly file: string;
  private state: AccessState | null = null;
  private writeQueue = Promise.resolve();

  constructor(directory: string) {
    this.file = join(directory, 'document-access.json');
  }

  async createDocument(name: string, owner: VerifiedIdentity): Promise<void> {
    await this.mutate((state) => {
      if (Object.hasOwn(state.documents, name)) throw new DocumentAccessError('document-already-exists', 409);
      Object.defineProperty(state.documents, name, { value: { members: { [principalKey(owner)]: member(owner, 'owner') }, invitations: [] }, enumerable: true, writable: true });
      state.identities[principalKey(owner)] = owner;
    });
  }

  async hasDocument(name: string): Promise<boolean> {
    return Object.hasOwn((await this.load()).documents, name);
  }

  async roleFor(name: string, identity: VerifiedIdentity): Promise<DocumentRole | null> {
    const state = await this.load();
    return Object.hasOwn(state.documents, name) ? state.documents[name].members[principalKey(identity)]?.role ?? null : null;
  }

  async can(name: string, identity: VerifiedIdentity, action: DocumentAction): Promise<boolean> {
    const role = await this.roleFor(name, identity);
    if (!role) return false;
    if (action === 'read') return true;
    if (action === 'write') return role === 'owner' || role === 'editor';
    return role === 'owner';
  }

  async list(name: string, identity: VerifiedIdentity): Promise<DocumentMember[]> {
    if (!(await this.can(name, identity, 'manage'))) throw new DocumentAccessError('permission-denied', 403);
    return Object.values((await this.load()).documents[name]?.members ?? []);
  }

  async grant(name: string, target: VerifiedIdentity, role: Exclude<DocumentRole, 'owner'>, actor?: VerifiedIdentity): Promise<DocumentMember> {
    return this.mutate((state) => {
      const document = this.requireDocument(state, name);
      if (actor && document.members[principalKey(actor)]?.role !== 'owner') throw new DocumentAccessError('permission-denied', 403);
      const current = document.members[principalKey(target)];
      if (current?.role === 'owner') throw new DocumentAccessError('use-ownership-transfer');
      const verified = state.identities[principalKey(target)] ?? current;
      if (actor && !verified) throw new DocumentAccessError('identity-not-verified', 400);
      const value = member(verified ?? target, role);
      document.members[principalKey(target)] = value;
      return value;
    });
  }

  async revoke(name: string, target: VerifiedIdentity, actor?: VerifiedIdentity): Promise<void> {
    await this.mutate((state) => {
      const document = this.requireDocument(state, name);
      if (actor && document.members[principalKey(actor)]?.role !== 'owner') throw new DocumentAccessError('permission-denied', 403);
      const key = principalKey(target);
      const current = document.members[key];
      if (!current) return;
      if (current.role === 'owner' && Object.values(document.members).filter((item) => item.role === 'owner').length === 1) {
        throw new DocumentAccessError('last-owner');
      }
      delete document.members[key];
    });
  }

  async transfer(name: string, target: VerifiedIdentity, actor: VerifiedIdentity): Promise<void> {
    await this.mutate((state) => {
      const document = this.requireDocument(state, name);
      if (document.members[principalKey(actor)]?.role !== 'owner') throw new DocumentAccessError('permission-denied', 403);
      if (principalKey(actor) === principalKey(target)) throw new DocumentAccessError('same-owner', 400);
      const verified = document.members[principalKey(target)];
      if (!verified) throw new DocumentAccessError('member-not-found', 400);
      document.members[principalKey(target)] = member(verified, 'owner');
      delete document.members[principalKey(actor)];
    });
  }

  async invite(name: string, email: string, role: Exclude<DocumentRole, 'owner'>, actor: VerifiedIdentity): Promise<PendingInvitation> {
    return this.mutate((state) => {
      const document = this.requireDocument(state, name);
      if (document.members[principalKey(actor)]?.role !== 'owner') throw new DocumentAccessError('permission-denied', 403);
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) throw new DocumentAccessError('invalid-email', 400);
      const invitation = { email: normalizeEmail(email), role, createdAt: Date.now() };
      document.invitations = document.invitations.filter((item) => item.email !== invitation.email);
      document.invitations.push(invitation);
      return invitation;
    });
  }

  async consumeInvitations(identity: VerifiedIdentity): Promise<void> {
    if (!identity.email || !identity.emailVerified) return;
    await this.mutate((state) => {
      for (const document of Object.values(state.documents)) {
        const invitations = document.invitations.filter((item) => item.email !== normalizeEmail(identity.email!));
        for (const invitation of document.invitations.filter((item) => item.email === normalizeEmail(identity.email!))) {
          if (!document.members[principalKey(identity)]) document.members[principalKey(identity)] = member(identity, invitation.role);
        }
        document.invitations = invitations;
      }
    });
  }

  async recordIdentity(identity: VerifiedIdentity): Promise<void> {
    await this.mutate((state) => { state.identities[principalKey(identity)] = identity; });
  }

  async migrateOwners(assignments: Array<{ docName: string; owner: VerifiedIdentity }>, apply: boolean): Promise<void> {
    await this.mutate((state) => {
      for (const { docName, owner } of assignments) {
        if (!docName || !owner.issuer || !owner.subject) throw new DocumentAccessError('invalid-migration', 400);
        if (Object.hasOwn(state.documents, docName)) {
          if (state.documents[docName].members[principalKey(owner)]?.role !== 'owner') throw new DocumentAccessError('document-already-owned');
        } else if (apply) {
          Object.defineProperty(state.documents, docName, { value: { members: { [principalKey(owner)]: member(owner, 'owner') }, invitations: [] }, enumerable: true, writable: true });
          state.identities[principalKey(owner)] = owner;
        }
      }
    }, apply);
  }

  async listInvitations(name: string, actor: VerifiedIdentity): Promise<PendingInvitation[]> {
    if (!(await this.can(name, actor, 'manage'))) throw new DocumentAccessError('permission-denied', 403);
    return (await this.load()).documents[name].invitations;
  }

  async revokeInvitation(name: string, email: string, actor: VerifiedIdentity): Promise<void> {
    await this.mutate((state) => {
      const document = this.requireDocument(state, name);
      if (document.members[principalKey(actor)]?.role !== 'owner') throw new DocumentAccessError('permission-denied', 403);
      document.invitations = document.invitations.filter((invitation) => invitation.email !== normalizeEmail(email));
    });
  }

  private requireDocument(state: AccessState, name: string): DocumentRecord {
    const document = Object.hasOwn(state.documents, name) ? state.documents[name] : undefined;
    if (!document) throw new DocumentAccessError('document-not-found', 404);
    return document;
  }

  private async load(): Promise<AccessState> {
    if (this.state) return this.state;
    try {
      const parsed = JSON.parse(await readFile(this.file, 'utf8')) as Partial<AccessState>;
      this.state ??= { documents: parsed.documents ?? {}, identities: parsed.identities ?? {} };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      this.state ??= { documents: {}, identities: {} };
    }
    return this.state;
  }

  private async mutate<T>(operation: (state: AccessState) => T | Promise<T>, persist = true): Promise<T> {
    let result!: T;
    let failure: unknown;
    const run = this.writeQueue.then(async () => {
      const state = structuredClone(await this.load());
      try {
        result = await operation(state);
        if (!persist) return;
        await mkdir(join(this.file, '..'), { recursive: true });
        const temporary = `${this.file}.${process.pid}.${Date.now()}.tmp`;
        await writeFile(temporary, JSON.stringify(state), 'utf8');
        await rename(temporary, this.file);
        this.state = state;
      } catch (error) {
        failure = error;
      }
    });
    this.writeQueue = run.then(() => undefined, () => undefined);
    await run;
    if (failure) throw failure;
    return result;
  }
}
