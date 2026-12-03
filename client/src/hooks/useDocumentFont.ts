import { useCallback, useEffect, useState } from 'react';
import * as Y from 'yjs';
import { DEFAULT_FONT, EditorFontId, resolveEditorFontId } from '../document/fonts';

const SETTINGS_MAP = 'documentSettings';
const FONT_KEY = 'fontFamily';

export function useDocumentFont(document: Y.Doc | null) {
  const [fontId, setFontId] = useState<EditorFontId>(DEFAULT_FONT);

  useEffect(() => {
    if (!document) return;
    const settings = document.getMap<string>(SETTINGS_MAP);
    const onChange = () => setFontId(resolveEditorFontId(settings.get(FONT_KEY)));
    onChange();
    settings.observe(onChange);
    return () => settings.unobserve(onChange);
  }, [document]);

  const setDocumentFont = useCallback((next: EditorFontId) => {
    if (!document) return;
    const settings = document.getMap<string>(SETTINGS_MAP);
    const current = settings.get(FONT_KEY);
    if (next === DEFAULT_FONT) {
      if (current !== undefined) settings.delete(FONT_KEY);
    } else if (current !== next) {
      settings.set(FONT_KEY, next);
    }
  }, [document]);

  return { fontId, setDocumentFont };
}
