import type * as Y from 'yjs';

export function documentTitle(document: Y.Doc): string {
  const value = document.getMap<unknown>('documentSettings').get('title');
  return typeof value === 'string' ? value.slice(0, 160) : '';
}
