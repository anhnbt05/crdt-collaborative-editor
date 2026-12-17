import { createConversation, deleteConversation, getConversation } from '../api/chatApi';
import type { Conversation } from '../model/chat';
import { readStorage, removeStorage, writeStorage } from '../../../shared/utils/storage';

const STORAGE_KEY = 'syncwrite:ai:conversation';

function isMissing(cause: unknown): boolean {
  return cause instanceof Error && cause.message === 'conversation_not_found';
}

function remember(conversation: Conversation, signal: AbortSignal): Conversation {
  signal.throwIfAborted();
  writeStorage(STORAGE_KEY, conversation.id);
  return conversation;
}

export async function restoreConversation(signal: AbortSignal): Promise<Conversation> {
  const storedId = readStorage(STORAGE_KEY);
  if (storedId) {
    try {
      return remember(await getConversation(storedId, signal), signal);
    } catch (cause) {
      if (!isMissing(cause)) throw cause;
      signal.throwIfAborted();
      removeStorage(STORAGE_KEY);
    }
  }
  return remember(await createConversation(signal), signal);
}

export async function replaceConversation(id: string, signal: AbortSignal): Promise<Conversation> {
  try {
    await deleteConversation(id, signal);
  } catch (cause) {
    if (!isMissing(cause)) throw cause;
  }
  signal.throwIfAborted();
  // Forget a deleted conversation even if creating its replacement fails.
  removeStorage(STORAGE_KEY);
  return remember(await createConversation(signal), signal);
}
