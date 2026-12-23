import type { Options } from 'ky';
import { httpClient } from '../../../shared/http/httpClient';
import { EventStreamParser } from './eventStream';
import type { AiSession, Conversation, StreamEvent } from '../model/chat';

const BASE = '/ai-api/v1';

async function request(path: string, init: Options = {}): Promise<Response> {
  let response: Response;
  try {
    response = await httpClient(BASE + path, {
      timeout: false,
      ...init,
      headers: { 'X-SyncWrite-AI': '1', ...init.headers },
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError')
      throw error;
    throw new Error('service_unavailable');
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as {
      error?: string;
    };
    throw new Error(body.error || 'service_unavailable');
  }
  return response;
}

export async function openAiSession(signal?: AbortSignal): Promise<AiSession> {
  return (
    await request('/session', { method: 'POST', signal })
  ).json() as Promise<AiSession>;
}

export async function createConversation(
  signal?: AbortSignal,
): Promise<Conversation> {
  return (
    await request('/conversations', { method: 'POST', signal })
  ).json() as Promise<Conversation>;
}

export async function getConversation(
  id: string,
  signal?: AbortSignal,
): Promise<Conversation> {
  return (
    await request(`/conversations/${encodeURIComponent(id)}`, { signal })
  ).json() as Promise<Conversation>;
}

export async function deleteConversation(
  id: string,
  signal?: AbortSignal,
): Promise<void> {
  await request(`/conversations/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    signal,
  });
}

export async function streamMessage(
  id: string,
  content: string,
  signal: AbortSignal,
  onEvent: (event: StreamEvent) => void,
  image?: string,
  documentId?: string,
): Promise<void> {
  const response = await request(
    `/conversations/${encodeURIComponent(id)}/messages`,
    {
      method: 'POST',
      json: { content, image, document_id: documentId },
      signal,
      timeout: false,
    },
  );
  if (
    !response.body ||
    !response.headers.get('Content-Type')?.includes('text/event-stream')
  )
    throw new Error('stream_failed');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const parser = new EventStreamParser();
  let completed = false;
  const dispatch = (text: string) => {
    for (const event of parser.push(text)) {
      if (event.event === 'error') throw new Error(event.data.error);
      if (event.event === 'done') completed = true;
      onEvent(event);
    }
  };
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      dispatch(decoder.decode(chunk.value, { stream: true }));
    }
    dispatch(decoder.decode());
    if (!completed) throw new Error('stream_incomplete');
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

export async function decideAiAction(
  id: string,
  accept: boolean,
  signal: AbortSignal,
): Promise<string | undefined> {
  const response = await request(
    `/actions/${encodeURIComponent(id)}${accept ? '/confirm' : ''}`,
    {
      method: accept ? 'POST' : 'DELETE',
      signal,
    },
  );
  const body = await response.json();
  return accept &&
    typeof body.result?.id === 'string' &&
    /^[A-Za-z0-9_-]{1,200}$/.test(body.result.id)
    ? body.result.id
    : undefined;
}
