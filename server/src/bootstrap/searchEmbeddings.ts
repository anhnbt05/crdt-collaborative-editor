import { GeminiSearchEmbeddings } from '../infrastructure/ai/geminiEmbeddings';
import { RemoteSearchEmbeddings } from '../infrastructure/ai/remoteEmbeddings';

/** Share the provider configuration between the server and the maintenance command. */
export function configuredSearchEmbeddings(env: NodeJS.ProcessEnv) {
  const enabled = env.DOCUMENT_SEARCH_ENABLED ?? 'false';
  if (!['true', 'false'].includes(enabled))
    throw new Error('DOCUMENT_SEARCH_ENABLED must be true or false');
  if (enabled === 'false') return;
  if (env.SEARCH_EMBEDDING_SERVICE_URL) {
    return new RemoteSearchEmbeddings(
      env.SEARCH_EMBEDDING_SERVICE_URL, env.SEARCH_EMBEDDING_SERVICE_TOKEN ?? '',
      env.SEARCH_EMBEDDING_MODEL,
    );
  }
  const key = env.SEARCH_EMBEDDING_API_KEY;
  if (!key) throw new Error('SEARCH_EMBEDDING_API_KEY is required for document search');
  return new GeminiSearchEmbeddings(key, env.SEARCH_EMBEDDING_MODEL);
}
