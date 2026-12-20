import { useEffect, useRef, useState, useCallback } from 'react';
import { useLocalSaveStatus } from './useLocalSaveStatus';
import {
  createCollaborationSession,
  initialCollaborationSnapshot,
  type CollaborationSession,
} from '../infrastructure/collaborationSession';
export type { ConnectionStatus, CollaborationProblem } from '../model/collaboration';

interface UseCollaborationOptions {
  docName: string;
  userId: string;
  userName: string;
  userColor?: string;
  draftScope?: string;
  includeLegacyDrafts?: boolean;
  editable?: boolean;
}

const COLORS = [
  '#FF6B6B',
  '#4ECDC4',
  '#45B7D1',
  '#96CEB4',
  '#FFEAA7',
  '#DDA0DD',
  '#98D8C8',
  '#F7DC6F',
  '#BB8FCE',
  '#85C1E9',
];

function hashCode(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash |= 0;
  }
  return hash;
}

/** React subscribes to a session; protocol and persistence details live in the browser adapter. */
export function useCollaboration({ docName, userId, userName, userColor, draftScope, includeLegacyDrafts, editable = true }: UseCollaborationOptions) {
  const sessionRef = useRef<CollaborationSession | null>(null);
  const freshRequested = useRef(false);
  const [attempt, setAttempt] = useState(0);
  const [snapshot, setSnapshot] = useState(initialCollaborationSnapshot);
  const color = userColor || COLORS[Math.abs(hashCode(userName)) % COLORS.length];
  const latestUser = useRef({ name: userName, color });
  latestUser.current = { name: userName, color };
  const localSaveStatus = useLocalSaveStatus(snapshot.ydoc, snapshot.draft?.persistence);

  useEffect(() => {
    const fresh = freshRequested.current;
    freshRequested.current = false;
    setSnapshot(initialCollaborationSnapshot());
    const session = createCollaborationSession({
      docName,
      draftScope,
      includeLegacyDrafts,
      editable,
      userId,
      fresh,
      getUser: () => latestUser.current,
      onChange: setSnapshot,
      onFollowRestore: () => {
        freshRequested.current = true;
        setAttempt((value) => value + 1);
      },
    });
    sessionRef.current = session;
    return () => {
      session.destroy();
      sessionRef.current = null;
    };
  }, [docName, userId, draftScope, includeLegacyDrafts, editable, attempt]);

  useEffect(() => {
    sessionRef.current?.updateUser({ name: userName, color });
  }, [userName, color, snapshot.compatibility]);

  const disconnect = useCallback(() => sessionRef.current?.disconnect(), []);
  const reconnect = useCallback(() => sessionRef.current?.reconnect(), []);
  const prepareForReload = useCallback(async () => {
    if (!sessionRef.current) throw new Error('Tài liệu chưa sẵn sàng để lưu.');
    await sessionRef.current.prepareForReload();
  }, []);
  const openServerCopy = useCallback(async () => {
    await prepareForReload();
    freshRequested.current = true;
    setAttempt((value) => value + 1);
  }, [prepareForReload]);

  const { draft, ...state } = snapshot;
  return {
    ...state,
    localSaveStatus,
    userName,
    userColor: color,
    disconnect,
    reconnect,
    prepareForReload,
    openServerCopy,
    activeDraft: draft?.reference,
  };
}
