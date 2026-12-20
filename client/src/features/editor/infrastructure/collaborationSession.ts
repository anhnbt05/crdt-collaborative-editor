import type { ConnectionStatus, CollaborationProblem } from '../model/collaboration';
import * as Y from 'yjs';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { persistBeforeReload } from './persistBeforeReload';
import { draftRegistryName, findDraftBackups, openLocalDraft, type LocalDraft, type DraftReference } from './localDraft';

import {
  COMPATIBILITY_CLOSE_CODE,
  RESTORE_CLOSE_CODE,
  contractParameters,
  readContract,
  sameContract,
  readRestoreGeneration,
} from '../../../../../shared/compatibility';
import { DOCUMENT_DELETED_CLOSE_CODE } from '../../../../../shared/documentAdmin';

interface UserPresence {
  name: string;
  color: string;
}

function isUserPresence(value: unknown): value is UserPresence {
  return (
    typeof value === 'object' &&
    value !== null &&
    'name' in value &&
    typeof value.name === 'string' &&
    'color' in value &&
    typeof value.color === 'string'
  );
}

export interface CollaborationSnapshot {
  ydoc: Y.Doc | null;
  provider: HocuspocusProvider | null;
  draft: LocalDraft | null;
  compatibility: 'checking' | 'allowed' | 'blocked';
  problem: CollaborationProblem | null;
  error: string | null;
  backups: DraftReference[];
  status: ConnectionStatus;
  connectedUsers: UserPresence[];
  isSynced: boolean;
  hasPendingLocalChanges: boolean;
  isSyncPaused: boolean;
}

export function initialCollaborationSnapshot(): CollaborationSnapshot {
  return {
    ydoc: null,
    provider: null,
    draft: null,
    compatibility: 'checking',
    problem: null,
    error: null,
    backups: [],
    status: 'connecting',
    connectedUsers: [],
    isSynced: false,
    hasPendingLocalChanges: false,
    isSyncPaused: false,
  };
}

function collaborationUrl(): string {
  const configured = import.meta.env.VITE_COLLABORATION_URL?.trim();
  if (configured) return configured;
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/collaboration`;
}

interface SessionOptions {
  docName: string;
  draftScope?: string;
  includeLegacyDrafts?: boolean;
  editable?: boolean;
  userId: string;
  fresh: boolean;
  getUser(): UserPresence;
  onChange(snapshot: CollaborationSnapshot): void;
  onFollowRestore(): void;
}

/** One lifetime owns the provider, local replica, restore fence and event subscriptions. */
export function createCollaborationSession({
  docName,
  draftScope,
  includeLegacyDrafts = false,
  editable = true,
  userId,
  fresh,
  getUser,
  onChange,
  onFollowRestore,
}: SessionOptions) {
  let activeProvider: HocuspocusProvider | null = null;
  let activeDocument: Y.Doc | null = null;
  let activeDraft: LocalDraft | null = null;
  let quarantineSave: Promise<unknown> | null = null;
  let disposed = false;
  let snapshot = initialCollaborationSnapshot();
  const publish = (change: Partial<CollaborationSnapshot>) => {
    if (disposed) return;
    snapshot = { ...snapshot, ...change, ydoc: activeDocument, provider: activeProvider, draft: activeDraft };
    onChange(snapshot);
  };
  const setCompatibility = (value: CollaborationSnapshot['compatibility']) => publish({ compatibility: value });
  const setProblem = (value: CollaborationSnapshot['problem']) => publish({ problem: value });
  const setError = (value: CollaborationSnapshot['error']) => publish({ error: value });
  const setBackups = (value: CollaborationSnapshot['backups']) => publish({ backups: value });
  const setStatus = (value: CollaborationSnapshot['status']) => publish({ status: value });
  const setConnectedUsers = (value: CollaborationSnapshot['connectedUsers']) => publish({ connectedUsers: value });
  const setIsSynced = (value: CollaborationSnapshot['isSynced']) => publish({ isSynced: value });
  const setHasPendingLocalChanges = (value: CollaborationSnapshot['hasPendingLocalChanges']) =>
    publish({ hasPendingLocalChanges: value });
  const setIsSyncPaused = (value: CollaborationSnapshot['isSyncPaused']) => publish({ isSyncPaused: value });
  let cleanup = () => {};
  let accepted = false;
  let blocked = false;
  // Hocuspocus starts reconnecting before delivering close; retain the last acknowledged state.
  let canFollowRestore = false;
  let generation: number | undefined;
  let acceptanceSave = Promise.resolve();
  const markDisconnected = () => {
    accepted = false;
    if (activeProvider) activeProvider.isConnected = false;
    setStatus('disconnected');
    setIsSynced(false);
    setConnectedUsers([]);
  };
  void openLocalDraft(draftRegistryName(docName, draftScope), __COLLABORATION_CONTRACT__, fresh)
    .then(async (draft) => {
      if (disposed) {
        await draft.close();
        return;
      }
      activeDraft = draft;
      activeDocument = draft.document;
      setHasPendingLocalChanges(Y.encodeStateVector(draft.document).length > 1);
      const extraBackups: DraftReference[] = [];
      if (includeLegacyDrafts) {
        try { extraBackups.push(...await findDraftBackups(docName, true)); }
        catch { setError('Không đọc được bản nháp cũ trên thiết bị.'); }
      }
      if (draftScope && !editable) {
        try { extraBackups.push(...await findDraftBackups(draftRegistryName(docName, `${userId}:edit`))); }
        catch { setError('Không đọc được bản nháp chỉnh sửa trước đó.'); }
      }
      if (disposed) { await draft.close(); return; }
      const backups = [...draft.backups, ...extraBackups];
      setBackups(backups);
      cleanup = () => {
        void draft.close();
      };
      if (draft.blocked) {
        setCompatibility('blocked');
        setProblem(draft.reference.deleted ? 'deleted' : 'local');
        markDisconnected();
        return;
      }
      if (draft.reference.verified) setCompatibility('allowed');
      const ydoc = draft.document;
      generation = draft.reference.restoreGeneration;
      const block = (reason: 'server' | 'restore' | 'deleted' = 'server', followRestore = false) => {
        if (disposed || blocked) return;
        blocked = true;
        activeProvider?.disconnect();
        markDisconnected();
        setCompatibility('blocked');
        setProblem(reason);
        setBackups([...backups, draft.reference]);
        quarantineSave = draft
          .quarantine(reason === 'deleted')
          .then(() => persistBeforeReload(ydoc, draft.persistence));
        if (followRestore)
          void quarantineSave
            .then(() => {
              if (disposed) return;
              onFollowRestore();
            })
            .catch(() => {});
        void quarantineSave.catch(() => {
          if (!disposed) setError('Chưa lưu được bản nháp. Hãy tải bản sao lưu trước khi rời trang.');
        });
      };
      const parameters = {
        userId,
        ...contractParameters(__COLLABORATION_CONTRACT__),
        restoreGeneration: generation === undefined ? 'new' : String(generation),
      };
      const provider = new HocuspocusProvider({
        url: collaborationUrl(),
        name: docName,
        ...(draftScope ? { token: 'cookie-session' } : {}),
        parameters,
        document: ydoc,
        broadcast: false,
        connect: false,
        preserveConnection: false,
        onConnect() {
          if (!blocked) setStatus('connected');
        },
        onDisconnect: markDisconnected,
        onAuthenticationFailed({ reason }) {
          markDisconnected();
          if (reason === 'document-deleted') block('deleted');
          else if (reason === 'restore-generation-mismatch' || reason === 'document-restored') block('restore');
          else if (reason === 'incompatible-contract' || reason === 'missing-or-invalid-contract' || reason === 'contract-unavailable' || reason === 'invalid-document-contract') block();
          else window.dispatchEvent(new Event('syncwrite-access-changed'));
        },
        onClose({ event }) {
          if (generation === undefined) parameters.restoreGeneration = 'unknown';
          markDisconnected();
          if (event.code === 4403) {
            activeProvider?.disconnect();
            window.dispatchEvent(new Event('syncwrite-access-changed'));
          }
          if (event.code === COMPATIBILITY_CLOSE_CODE) block();
          if (event.code === DOCUMENT_DELETED_CLOSE_CODE) block('deleted');
          if (event.code === RESTORE_CLOSE_CODE)
            block('restore', event.reason === 'document-restored' && canFollowRestore);
        },
        onStatus({ status }) {
          if (blocked) return;
          if (status === 'connected') setStatus('connected');
          else if (status === 'connecting') {
            accepted = false;
            if (activeProvider) activeProvider.isConnected = false;
            setStatus('connecting');
            setIsSynced(false);
          } else markDisconnected();
        },
        onStateless({ payload }) {
          try {
            const message = JSON.parse(payload) as { type?: string; contract?: unknown; restoreGeneration?: unknown };
            if (message.type !== 'compatibility') return;
            const contract = readContract(message.contract);
            if (!contract || !sameContract(contract, __COLLABORATION_CONTRACT__)) {
              block();
              return;
            }
            const serverGeneration = readRestoreGeneration(message.restoreGeneration);
            if (serverGeneration === null || (generation !== undefined && serverGeneration !== generation)) {
              block('restore');
              return;
            }
            generation = serverGeneration;
            parameters.restoreGeneration = String(serverGeneration);
            acceptanceSave = draft.bindGeneration(serverGeneration);
            void acceptanceSave.catch(() => block('restore'));
            accepted = true;
          } catch {
            block();
          }
        },
        onSynced({ state }) {
          if (!state || !accepted || blocked) {
            setIsSynced(false);
            return;
          }
          void acceptanceSave
            .then(() => draft.verify())
            .then(() => {
              if (!disposed && !blocked) setCompatibility('allowed');
            })
            .catch(() => {
              if (!disposed) {
                block();
                setError('Không lưu được thông tin bản nháp trên thiết bị.');
              }
            });
        },
      });
      // Hocuspocus 2 starts true; pre-open queued updates would be counted again by initial sync.
      provider.isConnected = false;
      activeProvider = provider;
      provider.setAwarenessField('user', getUser());
      const trackLocalEdit = (_update: Uint8Array, origin: unknown) => {
        if (origin !== draft.persistence && origin !== provider) {
          canFollowRestore = false;
          setHasPendingLocalChanges(true);
          setIsSynced(false);
        }
      };
      const trackAcknowledgement = () => {
        const synced = accepted && !blocked && provider.isConnected && provider.synced && !provider.hasUnsyncedChanges;
        canFollowRestore = synced;
        setIsSynced(synced);
        if (synced) setHasPendingLocalChanges(false);
      };
      const awarenessHandler = () => {
        const users: UserPresence[] = [];
        provider.awareness?.getStates().forEach((state: Record<string, unknown>, clientId: number) => {
          if (clientId !== ydoc.clientID && isUserPresence(state.user)) users.push(state.user);
        });
        setConnectedUsers(users);
      };
      ydoc.on('update', trackLocalEdit);
      provider.on('unsyncedChanges', trackAcknowledgement);
      provider.on('awarenessUpdate', awarenessHandler);
      cleanup = () => {
        ydoc.off('update', trackLocalEdit);
        provider.off('unsyncedChanges', trackAcknowledgement);
        provider.off('awarenessUpdate', awarenessHandler);
        provider.destroy();
        void draft.close();
      };
      void provider.connect();
      const profiles = ydoc.getMap<string>('userProfiles');
      if (editable && profiles.get(userId) !== getUser().name) profiles.set(userId, getUser().name);
    })
    .catch((cause: unknown) => {
      if (disposed) return;
      setCompatibility('blocked');
      setProblem('storage');
      setError(cause instanceof Error ? cause.message : 'Không mở được bản nháp trên thiết bị.');
    });
  const destroy = () => {
    disposed = true;
    cleanup();
    activeDraft = null;
    activeDocument = null;
    activeProvider = null;
  };

  const prepareForReload = async () => {
    const draft = activeDraft;
    if (!draft) throw new Error('Tài liệu chưa sẵn sàng để lưu.');
    if (quarantineSave) await quarantineSave.catch(() => draft.quarantine());
    await persistBeforeReload(draft.document, draft.persistence);
  };
  return {
    destroy,
    prepareForReload,
    updateUser(user: UserPresence) {
      activeProvider?.setAwarenessField('user', user);
      const profiles =
        snapshot.compatibility === 'allowed' ? activeDocument?.getMap<string>('userProfiles') : undefined;
      if (editable && profiles && profiles.get(userId) !== user.name) profiles.set(userId, user.name);
    },
    disconnect() {
      setIsSyncPaused(true);
      activeProvider?.disconnect();
      markDisconnected();
    },
    reconnect() {
      setIsSyncPaused(false);
      setStatus('connecting');
      setIsSynced(false);
      void activeProvider?.connect();
    },
  };
}
export type CollaborationSession = ReturnType<typeof createCollaborationSession>;
