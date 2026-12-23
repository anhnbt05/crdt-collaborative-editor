export interface AiAction {
  id: string;
  kind: 'create' | 'update' | 'delete' | 'share';
  payload: Record<string, unknown>;
  expires_at: number;
  preview: {
    title?: string;
    before?: string | null;
    after?: string | null;
    previous_title?: string;
    next_title?: string | null;
    append?: boolean;
    email?: string;
    previous_role?: string | null;
    next_role?: string | null;
  };
}

export function readAiActions(value: unknown): AiAction[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 6)
    throw new Error('stream_failed');
  return value.map((action) => {
    if (
      !action ||
      typeof action !== 'object' ||
      !/^[A-Za-z0-9_-]{20,200}$/.test(action.id) ||
      !['create', 'update', 'delete', 'share'].includes(action.kind) ||
      typeof action.expires_at !== 'number' ||
      !Number.isFinite(action.expires_at) ||
      !action.payload ||
      typeof action.payload !== 'object' ||
      !action.preview ||
      typeof action.preview !== 'object' ||
      Object.values(action.preview).some(
        (value) =>
          value !== null &&
          typeof value !== 'string' &&
          typeof value !== 'boolean',
      )
    )
      throw new Error('stream_failed');
    return action as AiAction;
  });
}
