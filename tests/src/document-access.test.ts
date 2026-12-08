import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  FileDocumentAccessStore,
  principalKey,
  type DocumentRole,
} from '../../server/src/documentAccess';
import { SessionStore, type VerifiedIdentity } from '../../server/src/auth';

const alice: VerifiedIdentity = {
  issuer: 'https://issuer.example',
  subject: 'alice-subject',
  email: 'alice@example.test',
  displayName: 'Alice',
};

const bob: VerifiedIdentity = {
  issuer: 'https://issuer.example',
  subject: 'bob-subject',
  email: 'bob@example.test',
  displayName: 'Bob',
};

describe('document access', () => {
  it('uses issuer and subject as the stable principal key', () => {
    expect(principalKey(alice)).toBe('https://issuer.example\u0000alice-subject');
    expect(principalKey({ ...alice, email: 'changed@example.test', displayName: 'Alicia' })).toBe(principalKey(alice));
  });

  it('persists owner, editor and viewer permissions and prevents the last owner removal', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'crdt-access-'));
    try {
      const store = new FileDocumentAccessStore(directory);
      await store.createDocument('doc', alice);
      expect(await store.roleFor('doc', alice)).toBe('owner');
      expect(await store.grant('doc', bob, 'editor')).toMatchObject({ role: 'editor' });
      expect(await store.roleFor('doc', bob)).toBe('editor');
      await store.grant('doc', bob, 'viewer');
      expect(await store.roleFor('doc', bob)).toBe('viewer');
      await expect(store.revoke('doc', alice)).rejects.toMatchObject({ reason: 'last-owner' });
      await store.revoke('doc', bob);
      expect(await store.roleFor('doc', bob)).toBeNull();

      const reloaded = new FileDocumentAccessStore(directory);
      expect(await reloaded.roleFor('doc', alice)).toBe('owner');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it.each([
    ['read', 'owner', true],
    ['read', 'editor', true],
    ['read', 'viewer', true],
    ['write', 'owner', true],
    ['write', 'editor', true],
    ['write', 'viewer', false],
    ['manage', 'owner', true],
    ['manage', 'editor', false],
    ['manage', 'viewer', false],
  ] as Array<[string, DocumentRole, boolean]>)('checks %s for %s', async (action, role, expected) => {
    const directory = await mkdtemp(join(tmpdir(), 'crdt-access-'));
    try {
      const store = new FileDocumentAccessStore(directory);
      await store.createDocument('doc', alice);
      if (role !== 'owner') await store.grant('doc', bob, role);
      const identity = role === 'owner' ? alice : bob;
      expect(await store.can('doc', identity, action as 'read' | 'write' | 'manage')).toBe(expected);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});

describe('session store', () => {
  it('expires sessions and supports explicit logout without exposing identity in the token', () => {
    let now = 1_000;
    const sessions = new SessionStore({ ttlMs: 100 });
    const token = sessions.create(alice, now);

    expect(token).not.toContain(alice.subject);
    expect(sessions.get(token, now)?.identity.subject).toBe(alice.subject);
    expect(sessions.get(token, now + 101)).toBeNull();

    const active = sessions.create(alice, now);
    sessions.revoke(active);
    expect(sessions.get(active, now)).toBeNull();
    now += 1;
    expect(sessions.get(active, now)).toBeNull();
  });
});
