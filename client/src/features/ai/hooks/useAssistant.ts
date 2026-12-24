import { useCallback, useEffect, useRef, useState } from 'react';
import { openAiSession, streamMessage } from '../api/chatApi';
import {
  replaceConversation,
  restoreConversation,
} from '../infrastructure/conversationSession';
import type { AiSession, ChatMessage } from '../model/chat';
import { aiErrorMessage, aiReplyText } from '../model/messages';
import { readAiActions } from '../model/actions';
import { readWebSources } from '../model/sources';

export function useAssistant(owner?: string, documentId?: string) {
  const [session, setSession] = useState<AiSession | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [contextLimited, setContextLimited] = useState(false);
  const [contextAcknowledged, setContextAcknowledged] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const operation = useRef<AbortController | null>(null);

  const begin = useCallback((kind: 'loading' | 'streaming') => {
    if (operation.current) return null;
    const abort = new AbortController();
    operation.current = abort;
    setLoading(kind === 'loading');
    setBusy(kind === 'streaming');
    setError(null);
    return abort;
  }, []);

  const finish = useCallback((abort: AbortController) => {
    if (operation.current !== abort) return;
    operation.current = null;
    setLoading(false);
    setBusy(false);
  }, []);

  const reportError = useCallback((cause: unknown, abort: AbortController) => {
    if (operation.current === abort && !abort.signal.aborted) {
      setError(aiErrorMessage(cause instanceof Error ? cause.message : ''));
    }
  }, []);

  const initialize = useCallback(async () => {
    const abort = begin('loading');
    if (!abort) return;
    try {
      const currentSession = await openAiSession(abort.signal);
      const current = await restoreConversation(abort.signal, owner);
      if (operation.current !== abort) return;
      setConversationId(current.id);
      setContextLimited(current.context_limited ?? false);
      setSession(currentSession);
      setMessages(
        current.messages.map((message, index) => ({
          ...message,
          content:
            message.role === 'assistant'
              ? aiReplyText(message.content)
              : message.content,
          id: `history-${index}`,
          webSources: readWebSources(message.web_sources),
          state: 'complete',
        })),
      );
    } catch (cause) {
      reportError(cause, abort);
    } finally {
      finish(abort);
    }
  }, [begin, finish, reportError, owner]);

  useEffect(() => {
    void initialize();
    return () => {
      operation.current?.abort();
      // A late response from this operation cannot update a remounted panel.
      operation.current = null;
    };
  }, [initialize]);

  const send = useCallback(
    async (content: string, image?: string) => {
      const id = conversationId;
      if (!id || !content.trim()) return;
      const abort = begin('streaming');
      if (!abort) return;
      const assistantId = crypto.randomUUID();
      setMessages((previous) => [
        ...previous,
        { id: crypto.randomUUID(), role: 'user', content, image },
        { id: assistantId, role: 'assistant', content: '', state: 'streaming' },
      ]);
      const update = (change: Partial<ChatMessage>) => {
        if (operation.current !== abort) return;
        setMessages((previous) =>
          previous.map((message) =>
            message.id === assistantId ? { ...message, ...change } : message,
          ),
        );
      };
      let answer = '';
      try {
        await streamMessage(
          id,
          content,
          abort.signal,
          (event) => {
            if (operation.current !== abort) return;
            if (event.event === 'start' || event.event === 'done') {
              setContextLimited(
                (previous) => previous || !!event.data.context_limited,
              );
            }
            if (event.event === 'delta') {
              answer += event.data.text;
              update({ content: answer });
            }
            if (event.event === 'done') {
              const actions = readAiActions(event.data.pending_actions);
              const text =
                event.data.text ||
                (event.data.message_code ? `[${event.data.message_code}]` : '');
              update({
                content: aiReplyText(text, actions.length > 0),
                state: 'complete',
                actions,
                webSources: readWebSources(event.data.sources),
              });
            }
          },
          image,
          session?.document_tools ? documentId : undefined,
        );
      } catch (cause) {
        update({ state: abort.signal.aborted ? 'stopped' : 'failed' });
        reportError(cause, abort);
      } finally {
        finish(abort);
      }
    },
    [begin, finish, reportError, conversationId, documentId, session?.document_tools],
  );

  const clear = useCallback(async () => {
    const id = conversationId;
    if (!id) return;
    const abort = begin('loading');
    if (!abort) return;
    try {
      const current = await replaceConversation(id, abort.signal, owner);
      if (operation.current !== abort) return;
      setConversationId(current.id);
      setMessages([]);
      setContextLimited(false);
      setContextAcknowledged(false);
    } catch (cause) {
      if (operation.current === abort) {
        // Initialization can recover whether deletion or replacement failed.
        setConversationId(null);
        setSession(null);
      }
      reportError(cause, abort);
    } finally {
      finish(abort);
    }
  }, [begin, finish, reportError, owner, conversationId]);

  return {
    conversationId,
    session,
    messages,
    busy,
    loading,
    error,
    send,
    clear,
    retry: initialize,
    showContextNotice: contextLimited && !contextAcknowledged,
    continueConversation: () => setContextAcknowledged(true),
    stop: () => operation.current?.abort(),
  };
}
