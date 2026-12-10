import * as Y from 'yjs';

export const SETTINGS_MAP = 'documentSettings';
export const FONT_KEY = 'fontFamily';
export const DEFAULT_FONT_ID = 'default';

export function documentFontId(document: Y.Doc): string {
  const value = document.getMap<unknown>(SETTINGS_MAP).get(FONT_KEY);
  return typeof value === 'string' && value ? value : DEFAULT_FONT_ID;
}
