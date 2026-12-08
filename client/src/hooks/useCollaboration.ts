import { useEffect, useRef, useState, useCallback } from 'react';
import * as Y from 'yjs';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { persistBeforeReload } from '../utils/persistBeforeReload';
import { openLocalDraft, type LocalDraft, type DraftReference } from '../utils/localDraft';
import { useLocalSaveStatus } from './useLocalSaveStatus';
import { COMPATIBILITY_CLOSE_CODE, RESTORE_CLOSE_CODE, contractParameters, readContract, sameContract, readRestoreGeneration } from '../../../shared/compatibility';

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected';

interface UseCollaborationOptions {
  docName: string;
  userId: string;
  userName: string;
  authenticated?: boolean;
  readOnly?: boolean;
  userColor?: string;
}

interface UserPresence {
  name: string;
  color: string;
}

function isUserPresence(value: unknown): value is UserPresence {
  return typeof value === 'object' && value !== null &&
    'name' in value && typeof value.name === 'string' &&
    'color' in value && typeof value.color === 'string';
}

const COLORS = [
  '#FF6B6B', '#4ECDC4', '#45B7D1', '#96CEB4', '#FFEAA7',
  '#DDA0DD', '#98D8C8', '#F7DC6F', '#BB8FCE', '#85C1E9',
];

function hashCode(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash |= 0;
  }
  return hash;
}

function collaborationUrl(): string {
  const configured = import.meta.env.VITE_COLLABORATION_URL?.trim();
  if (configured) return configured;
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.hostname}:1234`;
}

export function useCollaboration({ docName, userId, userName, userColor, authenticated = false, readOnly = false }: UseCollaborationOptions) {
  const ydocRef = useRef<Y.Doc | null>(null);
  const providerRef = useRef<HocuspocusProvider | null>(null);
  const draftRef = useRef<LocalDraft | null>(null);
  const quarantineSave = useRef<Promise<unknown> | null>(null);
  const freshRequested = useRef(false);
  const [attempt, setAttempt] = useState(0);
  const [compatibility, setCompatibility] = useState<'checking' | 'allowed' | 'blocked'>('checking');
  const [problem, setProblem] = useState<'local' | 'server' | 'storage' | 'restore' | 'access' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [backups, setBackups] = useState<DraftReference[]>([]);
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [connectedUsers, setConnectedUsers] = useState<Array<{ name: string; color: string }>>([]);
  const [isSynced, setIsSynced] = useState(false);
  const [hasPendingLocalChanges, setHasPendingLocalChanges] = useState(false);
  const [isSyncPaused, setIsSyncPaused] = useState(false);
  const localSaveStatus = useLocalSaveStatus(ydocRef.current, draftRef.current?.persistence);

  const color = userColor || COLORS[Math.abs(hashCode(userName)) % COLORS.length];
  const latestUserRef = useRef({ name: userName, color });
  latestUserRef.current = { name: userName, color };

  useEffect(() => {
    let disposed = false;
    let cleanup = () => {};
    let accepted = false;
    let blocked = false;
    // Hocuspocus starts reconnecting before delivering close; retain the last acknowledged state.
    let canFollowRestore = false;
    let generation: number | undefined;
    let acceptanceSave = Promise.resolve();
    const fresh = freshRequested.current;
    freshRequested.current = false;
    setCompatibility('checking');
    setProblem(null);
    setError(null);
    setIsSynced(false);
    setHasPendingLocalChanges(false);
    setIsSyncPaused(false);
    quarantineSave.current = null;
    const markDisconnected = () => {
      accepted = false;
      if (providerRef.current) providerRef.current.isConnected = false;
      setStatus('disconnected');
      setIsSynced(false);
      setConnectedUsers([]);
    };
    void openLocalDraft(docName, __COLLABORATION_CONTRACT__, fresh, userId, authenticated).then(async (draft) => {
      if (disposed) { await draft.close(); return; }
      draftRef.current = draft;
      ydocRef.current = draft.document;
      setHasPendingLocalChanges(Y.encodeStateVector(draft.document).length > 1);
      setBackups(draft.backups);
      cleanup = () => { void draft.close(); };
      if (draft.blocked) {
        setCompatibility('blocked');
        setProblem('local');
        markDisconnected();
        return;
      }
      if (draft.reference.verified) setCompatibility('allowed');
      const ydoc = draft.document;
      generation = draft.reference.restoreGeneration;
      const block = (reason: 'server' | 'restore' | 'access' = 'server', followRestore = false) => {
        if (disposed || blocked) return;
        blocked = true;
        providerRef.current?.disconnect();
        markDisconnected();
        setCompatibility('blocked');
        setProblem(reason);
        setBackups([...draft.backups, draft.reference]);
        quarantineSave.current = draft.quarantine().then(() => persistBeforeReload(ydoc, draft.persistence));
        if (followRestore) void quarantineSave.current.then(() => {
          if (disposed) return;
          freshRequested.current = true;
          setAttempt((value) => value + 1);
        }).catch(() => {});
        void quarantineSave.current.catch(() => {
          if (!disposed) setError('Chưa lưu được bản nháp. Hãy tải bản sao lưu trước khi rời trang.');
        });
      };
      const parameters = { userId, ...contractParameters(__COLLABORATION_CONTRACT__), restoreGeneration: generation === undefined ? 'new' : String(generation) };
      const provider = new HocuspocusProvider({
        url: collaborationUrl(),
        name: docName,
        parameters,
        document: ydoc,
        broadcast: false,
        connect: false,
        preserveConnection: false,
        onConnect() { if (!blocked) setStatus('connected'); },
        onDisconnect: markDisconnected,
        onClose({ event }) {
          if (generation === undefined) parameters.restoreGeneration = 'unknown';
          markDisconnected();
          if (event.code === COMPATIBILITY_CLOSE_CODE) block();
          if (event.code === RESTORE_CLOSE_CODE) block('restore', event.reason === 'document-restored' && canFollowRestore);
          if (event.code === 4401 || event.code === 4403) block('access');
        },
        onStatus({ status }) {
          if (blocked) return;
          if (status === 'connected') setStatus('connected');
          else if (status === 'connecting') {
            accepted = false;
            if (providerRef.current) providerRef.current.isConnected = false;
            setStatus('connecting');
            setIsSynced(false);
          } else markDisconnected();
        },
        onStateless({ payload }) {
          try {
            const message = JSON.parse(payload) as { type?: string; contract?: unknown; restoreGeneration?: unknown };
            if (message.type !== 'compatibility') return;
            const contract = readContract(message.contract);
            if (!contract || !sameContract(contract, __COLLABORATION_CONTRACT__)) { block(); return; }
            const serverGeneration = readRestoreGeneration(message.restoreGeneration);
            if (serverGeneration === null || (generation !== undefined && serverGeneration !== generation)) { block('restore'); return; }
            generation = serverGeneration;
            parameters.restoreGeneration = String(serverGeneration);
            acceptanceSave = draft.bindGeneration(serverGeneration);
            void acceptanceSave.catch(() => block('restore'));
            accepted = true;
          } catch { block(); }
        },
        onSynced({ state }) {
          if (!state || !accepted || blocked) { setIsSynced(false); return; }
          void acceptanceSave.then(() => draft.verify()).then(() => {
            if (!disposed && !blocked) setCompatibility('allowed');
          }).catch(() => {
            if (!disposed) {
              block();
              setError('Không lưu được thông tin bản nháp trên thiết bị.');
            }
          });
        },
      });
      // Hocuspocus 2 starts true; pre-open queued updates would be counted again by initial sync.
      provider.isConnected = false;
      providerRef.current = provider;
      provider.setAwarenessField('user', latestUserRef.current);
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
        if (authenticated && (!accepted || provider.hasUnsyncedChanges)) void draft.quarantine().catch(() => {});
        ydoc.off('update', trackLocalEdit);
        provider.off('unsyncedChanges', trackAcknowledgement);
        provider.off('awarenessUpdate', awarenessHandler);
        provider.destroy();
        void draft.close();
      };
      void provider.connect();
      const profiles = ydoc.getMap<string>('userProfiles');
      if (!readOnly && profiles.get(userId) !== latestUserRef.current.name) profiles.set(userId, latestUserRef.current.name);
    }).catch((cause: unknown) => {
      if (disposed) return;
      setCompatibility('blocked');
      setProblem('storage');
      setError(cause instanceof Error ? cause.message : 'Không mở được bản nháp trên thiết bị.');
    });
    return () => {
      disposed = true;
      cleanup();
      draftRef.current = null;
      ydocRef.current = null;
      providerRef.current = null;
    };
  }, [docName, userId, authenticated, readOnly, attempt]);

  useEffect(() => {
    providerRef.current?.setAwarenessField('user', { name: userName, color });
    const profiles = compatibility === 'allowed' ? ydocRef.current?.getMap<string>('userProfiles') : undefined;
    if (!readOnly && profiles && profiles.get(userId) !== userName) profiles.set(userId, userName);
  }, [userId, userName, color, compatibility, readOnly]);

  const disconnect = useCallback(() => {
    setIsSyncPaused(true);
    providerRef.current?.disconnect();
    setStatus('disconnected');
    setIsSynced(false);
    setConnectedUsers([]);
  }, []);

  const reconnect = useCallback(() => {
    setIsSyncPaused(false);
    setStatus('connecting');
    setIsSynced(false);
    providerRef.current?.connect();
  }, []);

  const prepareForReload = useCallback(async () => {
    const draft = draftRef.current;
    if (!draft) throw new Error('Tài liệu chưa sẵn sàng để lưu.');
    if (quarantineSave.current) await quarantineSave.current.catch(() => draft.quarantine());
    await persistBeforeReload(draft.document, draft.persistence);
  }, []);

  const openServerCopy = useCallback(async () => {
    await prepareForReload();
    freshRequested.current = true;
    setAttempt((value) => value + 1);
  }, [prepareForReload]);

  return {
    ydoc: ydocRef.current,
    provider: providerRef.current,
    status,
    connectedUsers,
    isSynced,
    hasPendingLocalChanges,
    localSaveStatus,
    isSyncPaused,
    userName,
    userColor: color,
    disconnect,
    reconnect,
    prepareForReload,
    compatibility,
    problem,
    error,
    backups,
    activeDraft: draftRef.current?.reference,
    openServerCopy,
  };
}
