import { markdownTable } from '../../../shared/utils/markdown';

export const MAX_MESSAGE_LENGTH = 8000;
export const CHAT_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;

export function insertMessageTable(
  text: string,
  start: number,
  end: number,
  rows: readonly (readonly string[])[],
) {
  // Reject oversized sparse grids before padding short rows to the widest row.
  const columns = rows.reduce((max, row) => Math.max(max, row.length), 0);
  const minimumRowLength = 1 + 3 * columns;
  if ((rows.length + 1) * minimumRowLength > MAX_MESSAGE_LENGTH) return null;

  const prefix = text.slice(0, start);
  const suffix = text.slice(end);
  const value = [prefix, markdownTable(rows), suffix].filter(Boolean).join('\n\n');
  return value.length <= MAX_MESSAGE_LENGTH ? { value, cursor: value.length - suffix.length } : null;
}
