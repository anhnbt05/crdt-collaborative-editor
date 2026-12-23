import {
  createConversation,
  deleteConversation,
  getConversation,
} from '../api/chatApi';
import type { Conversation } from '../model/chat';
import {
  readStorage,
  removeStorage,
  writeStorage,
} from '../../../shared/utils/storage';

const STORAGE_KEY = 'syncwrite:ai:conversation';

function isMissing(cause: unknown): boolean {
  return cause instanceof Error && cause.message === 'conversation_not_found';
}

function remember(
  conversation: Conversation,
  signal: AbortSignal,
  key: string,
): Conversation {
  signal.throwIfAborted();
  writeStorage(key, conversation.id);
  return conversation;
}

export async function restoreConversation(
  signal: AbortSignal,
  owner?: string,
): Promise<Conversation> {
  const key = owner ? `${STORAGE_KEY}:${owner}` : STORAGE_KEY;
  const storedId = readStorage(key);
  if (storedId) {
    try {
      return remember(await getConversation(storedId, signal), signal, key);
    } catch (cause) {
      if (!isMissing(cause)) throw cause;
      signal.throwIfAborted();
      removeStorage(key);
    }
  }
  return remember(await createConversation(signal), signal, key);
}

export async function replaceConversation(
  id: string,
  signal: AbortSignal,
  owner?: string,
): Promise<Conversation> {
  const key = owner ? `${STORAGE_KEY}:${owner}` : STORAGE_KEY;
  try {
    await deleteConversation(id, signal);
  } catch (cause) {
    if (!isMissing(cause)) throw cause;
  }
  signal.throwIfAborted();
  // Forget a deleted conversation even if creating its replacement fails.
  removeStorage(key);
  return remember(await createConversation(signal), signal, key);
}
