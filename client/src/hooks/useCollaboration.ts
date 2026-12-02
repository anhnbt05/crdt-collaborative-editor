import { useEffect, useRef, useState, useCallback } from 'react';
import * as Y from 'yjs';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { IndexeddbPersistence } from 'y-indexeddb';

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected';

interface UseCollaborationOptions {
  docName: string;
  userName: string;
  userColor?: string;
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

export function useCollaboration({ docName, userName, userColor }: UseCollaborationOptions) {
  const ydocRef = useRef<Y.Doc | null>(null);
  const providerRef = useRef<HocuspocusProvider | null>(null);
  const indexeddbRef = useRef<IndexeddbPersistence | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [connectedUsers, setConnectedUsers] = useState<Array<{ name: string; color: string }>>([]);
  const [isSynced, setIsSynced] = useState(false);

  const color = userColor || COLORS[Math.abs(hashCode(userName)) % COLORS.length];
  const latestUserRef = useRef({ name: userName, color });
  latestUserRef.current = { name: userName, color };

  useEffect(() => {
    const ydoc = new Y.Doc();
    ydocRef.current = ydoc;

    const indexeddbProvider = new IndexeddbPersistence(docName, ydoc);
    indexeddbRef.current = indexeddbProvider;

    indexeddbProvider.on('synced', () => {
      console.log(`[IndexedDB] Document "${docName}" loaded from local storage`);
    });

    const provider = new HocuspocusProvider({
      url: 'ws://localhost:1234',
      name: docName,
      document: ydoc,
      onConnect() {
        setStatus('connected');
      },
      onDisconnect() {
        setStatus('disconnected');
      },
      onClose() {
        setStatus('disconnected');
      },
      onStatus({ status }: { status: string }) {
        if (status === 'connected') setStatus('connected');
        else if (status === 'connecting') setStatus('connecting');
        else setStatus('disconnected');
      },
      onSynced({ state }: { state: boolean }) {
        setIsSynced(state);
      },
    });

    providerRef.current = provider;
    provider.setAwarenessField('user', latestUserRef.current);

    const awarenessHandler = () => {
      const states = provider.awareness?.getStates();
      if (states) {
        const users: Array<{ name: string; color: string }> = [];
        states.forEach((state: any, clientId: number) => {
          if (state.user && clientId !== ydoc.clientID) {
            users.push(state.user);
          }
        });
        setConnectedUsers(users);
      }
    };

    provider.on('awarenessUpdate', awarenessHandler);

    return () => {
      provider.off('awarenessUpdate', awarenessHandler);
      provider.destroy();
      indexeddbProvider.destroy();
      ydoc.destroy();
    };
  }, [docName]);

  // Update presence name/color live without tearing down the WebSocket or Y.Doc.
  useEffect(() => {
    providerRef.current?.setAwarenessField('user', { name: userName, color });
  }, [userName, color]);

  const disconnect = useCallback(() => {
    providerRef.current?.disconnect();
    setStatus('disconnected');
    setIsSynced(false);
  }, []);

  const reconnect = useCallback(() => {
    setStatus('connecting');
    providerRef.current?.connect();
  }, []);

  return {
    ydoc: ydocRef.current,
    provider: providerRef.current,
    status,
    connectedUsers,
    isSynced,
    userName,
    userColor: color,
    disconnect,
    reconnect,
  };
}
