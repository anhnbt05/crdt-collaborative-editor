import { RequestError } from './requestError';

export interface AiDocumentChange {
  title?: string;
  find_text?: string;
  replacement?: string;
  append_text?: string;
}

export type AiDocumentMutation =
  | { kind: 'create'; title: string; text?: string }
  | { kind: 'update'; id: string; revision: string; change: AiDocumentChange }
  | { kind: 'delete'; id: string; revision: string };

function optionalText(
  body: Record<string, unknown>,
  key: string,
  max: number,
  allowEmpty = false,
) {
  const value = body[key];
  if (value === undefined) return;
  if (
    typeof value !== 'string' ||
    value.length > max ||
    (!allowEmpty && !value.trim())
  )
    throw new RequestError(400, 'invalid_ai_action');
  return value;
}

function requireFields(body: Record<string, unknown>, allowed: string[]) {
  if (Object.keys(body).some((key) => !allowed.includes(key)))
    throw new RequestError(400, 'invalid_ai_action');
}

function requireRevision(id: string, revision: string | undefined): string {
  if (!id || !revision || !/^[A-Za-z0-9_-]{1,200}$/.test(revision))
    throw new RequestError(409, 'document_changed');
  return revision;
}

export function createAiDocumentMutation(
  body: Record<string, unknown>,
): AiDocumentMutation {
  requireFields(body, ['title', 'text']);
  const title = optionalText(body, 'title', 80);
  const text = optionalText(body, 'text', 16000, true);
  if (!title) throw new RequestError(400, 'invalid_ai_action');
  return { kind: 'create', title, text };
}

export function updateAiDocumentMutation(
  id: string,
  revision: string | undefined,
  body: Record<string, unknown>,
): AiDocumentMutation {
  requireFields(body, ['title', 'find_text', 'replacement', 'append_text']);
  const title = optionalText(body, 'title', 80);
  const find = optionalText(body, 'find_text', 16000);
  const replacement = optionalText(body, 'replacement', 16000, true);
  const append = optionalText(body, 'append_text', 16000, true);
  if (
    (!title && find === undefined && append === undefined) ||
    (find === undefined) !== (replacement === undefined) ||
    (find !== undefined && append !== undefined)
  )
    throw new RequestError(400, 'invalid_ai_action');
  return {
    kind: 'update',
    id,
    revision: requireRevision(id, revision),
    change: { title, find_text: find, replacement, append_text: append },
  };
}

export function deleteAiDocumentMutation(
  id: string,
  revision: string | undefined,
): AiDocumentMutation {
  return { kind: 'delete', id, revision: requireRevision(id, revision) };
}

export function aiMutationFingerprintParts(
  mutation: AiDocumentMutation,
): unknown[] {
  if (mutation.kind === 'create')
    return [
      'create',
      null,
      null,
      mutation.title,
      undefined,
      undefined,
      mutation.text,
    ];
  if (mutation.kind === 'delete')
    return [
      'delete',
      mutation.id,
      mutation.revision,
      undefined,
      undefined,
      undefined,
      undefined,
    ];
  const { id, revision, change } = mutation;
  return [
    'update',
    id,
    revision,
    change.title,
    change.find_text,
    change.replacement,
    change.append_text,
  ];
}
