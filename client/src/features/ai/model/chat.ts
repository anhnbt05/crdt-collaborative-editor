import type { AiAction } from './actions';
import type { WebSource } from './sources';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  image?: string;
  actions?: AiAction[];
  webSources?: WebSource[];
  state?: 'streaming' | 'complete' | 'stopped' | 'failed';
}

export interface Conversation {
  id: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string; web_sources?: unknown }>;
  context_limited?: boolean;
}

export interface AiSession {
  mode: 'local' | 'backend';
  document_tools: boolean;
  history_store: 'memory' | 'redis';
  history_ttl_seconds: number;
  model_configured: boolean;
  model_name?: string | null;
  web_search?: boolean;
}

export type StreamEvent =
  | {
      event: 'start';
      data: { conversation_id: string; context_limited?: boolean };
    }
  | { event: 'delta'; data: { text: string } }
  | { event: 'tool'; data: { name: string } }
  | {
      event: 'done';
      data: {
        text: string;
        status: string;
        message_code: string | null;
        context_limited?: boolean;
        pending_actions?: unknown;
        sources?: unknown;
      };
    }
  | { event: 'error'; data: { error: string } };
