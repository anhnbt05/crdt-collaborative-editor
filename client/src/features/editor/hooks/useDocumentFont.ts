import { useCallback } from 'react';
import type * as Y from 'yjs';
import { DEFAULT_FONT, EditorFontId, resolveEditorFontId } from '../../../shared/document/fonts';
import { useDocumentSetting } from './useDocumentSetting';

export function useDocumentFont(document: Y.Doc | null) {
  const [storedFont, setFont] = useDocumentSetting(document, 'fontFamily');
  const fontId = resolveEditorFontId(storedFont);

  const setDocumentFont = useCallback((next: EditorFontId) => {
    setFont(next === DEFAULT_FONT ? undefined : next);
  }, [setFont]);

  return { fontId, setDocumentFont };
}
