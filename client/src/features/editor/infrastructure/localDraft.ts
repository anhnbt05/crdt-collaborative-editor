import * as Y from 'yjs';
import { IndexeddbPersistence } from 'y-indexeddb';
import { CollaborationContract, CURRENT_CONTRACT, upgradeStoredContract, readContract, sameContract, readRestoreGeneration } from '../../../../../shared/compatibility';

export interface DraftReference {
  database: string;
  contract: CollaborationContract | null;
  quarantined?: boolean;
  deleted?: boolean;
  verified?: boolean;
  restoreGeneration?: number;
}

interface DraftRegistry {
  active: DraftReference;
  archived: DraftReference[];
  legacyAcknowledged: boolean;
}

function readReference(value: unknown): DraftReference {
  if (!value || typeof value !== 'object' || !('database' in value) || typeof value.database !== 'string' ||
    !('contract' in value) || !readContract(value.contract)) throw new Error('Thông tin bản nháp không hợp lệ. Dữ liệu vẫn được giữ trên thiết bị.');
  return {
    database: value.database, contract: readContract(value.contract),
    quarantined: 'quarantined' in value && value.quarantined === true,
    deleted: 'deleted' in value && value.deleted === true,
    verified: 'verified' in value && value.verified === true,
    restoreGeneration: 'restoreGeneration' in value ? readRestoreGeneration(value.restoreGeneration) ?? undefined : undefined,
  };
}

function updateRegistry(name: string, update: (current: DraftRegistry | null) => DraftRegistry): Promise<DraftRegistry> {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open('crdt-editor-draft-registry', 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore('documents');
    opening.onerror = () => reject(new Error('Không mở được nơi lưu bản nháp trên thiết bị.'));
    opening.onblocked = () => reject(new Error('Nơi lưu bản nháp đang được tab khác sử dụng. Hãy thử lại.'));
    opening.onsuccess = () => {
      const db = opening.result;
      const transaction = db.transaction('documents', 'readwrite');
      const store = transaction.objectStore('documents');
      let next: DraftRegistry;
      let failure: unknown;
      const request = store.get(name);
      request.onsuccess = () => {
        try {
          const stored = request.result as DraftRegistry | undefined;
          const current = stored ? {
            active: readReference(stored.active),
            archived: stored.archived.map(readReference),
            legacyAcknowledged: stored.legacyAcknowledged === true,
          } : null;
          next = update(current);
          store.put(next, name);
        } catch (error) {
          failure = error;
          transaction.abort();
        }
      };
      transaction.oncomplete = () => { db.close(); resolve(next); };
      transaction.onabort = transaction.onerror = () => {
        db.close();
        reject(failure ?? new Error('Không lưu được thông tin bản nháp trên thiết bị.'));
      };
    };
  });
}

async function hydrate(database: string) {
  const document = new Y.Doc();
  const persistence = new IndexeddbPersistence(database, document);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      persistence.whenSynced,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Chưa đọc được bản nháp trên thiết bị. Hãy thử lại.')), 8000);
      }),
    ]);
    return { document, persistence };
  } catch (error) {
    await persistence.destroy();
    document.destroy();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/** Scoped keys cannot collide with a pre-authentication document ID. */
export function draftRegistryName(documentName: string, scope?: string): string {
  return scope ? `\u0000account:${scope}:${documentName}` : documentName;
}

/** Older replicas are exported through recovery, never attached to the newly scoped live replica. */
export async function findDraftBackups(name: string, includeRawLegacy = false): Promise<DraftReference[]> {
  const registered = await new Promise<DraftReference[]>((resolve, reject) => {
    const opening = indexedDB.open('crdt-editor-draft-registry', 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore('documents');
    opening.onerror = () => reject(opening.error);
    opening.onblocked = () => reject(new Error('Nơi lưu bản nháp đang được sử dụng.'));
    opening.onsuccess = () => {
      const db = opening.result;
      const request = db.transaction('documents', 'readonly').objectStore('documents').get(name);
      request.onsuccess = () => {
        try {
          const stored = request.result as DraftRegistry | undefined;
          resolve(stored ? [readReference(stored.active), ...stored.archived.map(readReference)] : []);
        } catch (error) { reject(error); }
        finally { db.close(); }
      };
      request.onerror = () => { db.close(); reject(request.error); };
    };
  });
  if (!includeRawLegacy) return registered;
  const legacy = await hydrate(name);
  try {
    if (Y.encodeStateVector(legacy.document).length > 1) registered.push({ database: name, contract: null });
  } finally {
    await legacy.persistence.destroy();
    legacy.document.destroy();
  }
  return registered;
}

export async function openLocalDraft(name: string, contract: CollaborationContract, fresh = false) {
  const registry = await updateRegistry(name, (current) => {
    if (current && !fresh) {
      // Additive migration keeps raw Yjs, verification and restore fencing intact.
      // Do not promote unversioned, pre-restore-protocol or quarantined drafts.
      const previous = current.active.contract;
      if (!current.active.quarantined && previous?.protocolVersion === 2 &&
        sameContract(upgradeStoredContract(previous), CURRENT_CONTRACT) && sameContract(contract, CURRENT_CONTRACT)) {
        return { ...current, active: { ...current.active, contract } };
      }
      return current;
    }
    return {
      active: { database: `crdt-editor-document:${crypto.randomUUID()}`, contract },
      archived: current ? [...current.archived, current.active] : [],
      legacyAcknowledged: fresh,
    };
  });
  // Hydrate raw Yjs only. Unknown content must never be attached to Tiptap.
  const legacy = await hydrate(name);
  const hasLegacy = Y.encodeStateVector(legacy.document).length > 1;
  await legacy.persistence.destroy();
  legacy.document.destroy();
  const active = await hydrate(registry.active.database);
  const blocked = !!registry.active.quarantined || !sameContract(registry.active.contract!, contract) ||
    (registry.active.restoreGeneration === undefined && Y.encodeStateVector(active.document).length > 1) ||
    (hasLegacy && !registry.legacyAcknowledged);
  const backups: DraftReference[] = [...registry.archived];
  if (hasLegacy) backups.push({ database: name, contract: null });
  if (blocked) backups.push(registry.active);
  const updateReference = async (change: Partial<DraftReference>) => {
    await updateRegistry(name, (current) => {
      if (!current) throw new Error('Không tìm thấy thông tin bản nháp.');
      const update = (reference: DraftReference) => reference.database === registry.active.database ? { ...reference, ...change } : reference;
      return { ...current, active: update(current.active), archived: current.archived.map(update) };
    });
    Object.assign(registry.active, change);
  };
  return {
    ...active,
    reference: registry.active,
    blocked,
    backups,
    bindGeneration: (restoreGeneration: number) => {
      if (readRestoreGeneration(restoreGeneration) === null ||
        (registry.active.restoreGeneration !== undefined && registry.active.restoreGeneration !== restoreGeneration)) {
        return Promise.reject(new Error('Mốc của bản nháp đã thay đổi. Hãy giữ riêng bản nháp này.'));
      }
      return updateReference({ restoreGeneration });
    },
    verify: () => updateReference({ verified: true }),
    quarantine: (deleted = false) => updateReference({ quarantined: true, ...(deleted ? { deleted: true } : {}) }),
    close: async () => { await active.persistence.destroy(); active.document.destroy(); },
  };
}

export type LocalDraft = Awaited<ReturnType<typeof openLocalDraft>>;

export async function readDraft<T>(reference: DraftReference, liveDocument: Y.Doc | undefined, read: (doc: Y.Doc) => T): Promise<T> {
  if (liveDocument) return read(liveDocument);
  const stored = await hydrate(reference.database);
  try {
    return read(stored.document);
  } finally {
    await stored.persistence.destroy();
    stored.document.destroy();
  }
}
