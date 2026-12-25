import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AiIdentity } from '../../application/ports/ai';
import type { DocumentSearchApplication } from '../../application/ports/documentSearch';
import { RequestError } from '../../domain/requestError';
import { readJsonBody } from '../security/requestSecurity';
import { replyJson, requireHttpMethod } from './httpResponse';

/** Validate the search transport independently of document mutation endpoints. */
export async function aiSearchHttp(
  request: IncomingMessage, response: ServerResponse, identity: AiIdentity,
  search?: DocumentSearchApplication,
) {
  requireHttpMethod(request, response, 'POST');
  if (!search) throw new RequestError(503, 'document_search_unavailable');
  const body = await readJsonBody(request, 8192);
  if (Object.keys(body).some(key => key !== 'query') ||
      typeof body.query !== 'string' || !body.query.trim() || body.query.length > 1000)
    throw new RequestError(400, 'invalid_search_query');
  replyJson(response, await search.search(identity, body.query.trim()));
}
