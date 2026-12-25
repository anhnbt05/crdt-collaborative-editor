import type { onRequestPayload } from '@hocuspocus/server';
import type { AiDelegationBroker } from '../../application/ports/ai';
import { RequestError } from '../../domain/requestError';
import { replyJson, requireHttpMethod } from './httpResponse';
import type { AiDocumentsApplication } from '../../application/ports/aiDocuments';
import { readJsonBody } from '../security/requestSecurity';
import type { AiSharingApplication } from '../../application/ports/aiSharing';
import type { DocumentSearchApplication } from '../../application/ports/documentSearch';
import { aiSearchHttp } from './aiSearchHttp';
import {
  createAiDocumentMutation,
  updateAiDocumentMutation,
  deleteAiDocumentMutation,
} from '../../domain/aiDocumentMutation';

export function createAiBackendHttp(
  broker: AiDelegationBroker | undefined,
  documents?: AiDocumentsApplication,
  sharing?: AiSharingApplication,
  search?: DocumentSearchApplication,
) {
  return async ({ request, response }: onRequestPayload, url: URL) => {
    if (!url.pathname.startsWith('/api/ai/')) return;
    if (!broker) throw new RequestError(503, 'service_unavailable');
    const bearer = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(
      request.headers.authorization ?? '',
    );
    if (!bearer) throw new RequestError(401, 'authentication_required');
    const identity = await broker.resolve(bearer[1]);
    if (url.pathname === '/api/ai/search' && search &&
        request.headers['x-syncwrite-search'] === 'passages-v1')
      return aiSearchHttp(request, response, identity, search);
    if (url.pathname === '/api/ai/session') {
      requireHttpMethod(request, response, 'GET');
      replyJson(response, {
        user_id: identity.account.id,
        can_create_documents: !!documents,
      });
    }
    if (!documents) throw new RequestError(503, 'document_tools_unavailable');
    const sharingRoute =
      /^\/api\/ai\/documents\/([A-Za-z0-9_-]{1,200})\/sharing$/.exec(
        url.pathname,
      );
    if (sharingRoute && sharing) {
      const id = sharingRoute[1];
      if (request.method === 'GET')
        replyJson(response, await sharing.get(identity, id));
      requireHttpMethod(request, response, 'PATCH');
      const action = request.headers['idempotency-key'];
      const revision = /^"([A-Za-z0-9_-]{1,200})"$/.exec(
        String(request.headers['if-match'] ?? ''),
      )?.[1];
      if (typeof action !== 'string')
        throw new RequestError(400, 'action_key_required');
      replyJson(
        response,
        await sharing.execute(
          identity,
          id,
          await readJsonBody(request),
          action,
          revision,
        ),
      );
    }
    if (url.pathname === '/api/ai/search') {
      // The query can quote private content, so keep it out of URLs and access logs.
      requireHttpMethod(request, response, 'POST');
      const { query } = await readJsonBody(request);
      if (typeof query !== 'string' || !query.trim() || query.length > 1000)
        throw new RequestError(400, 'invalid_search_query');
      replyJson(response, await documents.search(identity, query.trim()));
    }
    if (url.pathname === '/api/ai/documents') {
      if (request.method === 'GET')
        replyJson(response, await documents.list(identity));
      requireHttpMethod(request, response, 'POST');
      const action = request.headers['idempotency-key'];
      if (typeof action !== 'string')
        throw new RequestError(400, 'action_key_required');
      replyJson(
        response,
        await documents.execute(
          identity,
          createAiDocumentMutation(await readJsonBody(request, 136 * 1024)),
          action,
        ),
        201,
      );
    }
    const document = /^\/api\/ai\/documents\/([A-Za-z0-9_-]{1,200})$/.exec(
      url.pathname,
    );
    if (document) {
      const id = document[1];
      if (request.method === 'GET')
        replyJson(response, await documents.get(identity, id));
      if (!['PATCH', 'DELETE'].includes(request.method ?? ''))
        throw new RequestError(405, 'method-not-allowed');
      const action = request.headers['idempotency-key'];
      const revision = /^"([A-Za-z0-9_-]{1,200})"$/.exec(
        String(request.headers['if-match'] ?? ''),
      )?.[1];
      if (typeof action !== 'string')
        throw new RequestError(400, 'action_key_required');
      replyJson(
        response,
        await documents.execute(
          identity,
          request.method === 'PATCH'
            ? updateAiDocumentMutation(
                id,
                revision,
                await readJsonBody(request, 136 * 1024),
              )
            : deleteAiDocumentMutation(id, revision),
          action,
        ),
      );
    }
    throw new RequestError(404, 'not-found');
  };
}
