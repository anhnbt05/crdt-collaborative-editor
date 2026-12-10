import { useEffect } from 'react';
import type * as Y from 'yjs';
import { getDocumentTitle } from '../../../shared/utils/documentName';
import { useDocumentSetting } from './useDocumentSetting';

export function useDocumentTitle(document: Y.Doc | null, docId: string, initialTitle: string | undefined, onChange: (title: string) => void) {
  const [storedTitle, setTitle] = useDocumentSetting(document, 'title');
  const title = typeof storedTitle === 'string' && storedTitle.trim()
    ? storedTitle
    : initialTitle || getDocumentTitle(docId);

  useEffect(() => {
    if (document && initialTitle && storedTitle === undefined) setTitle(initialTitle);
  }, [document, initialTitle, storedTitle, setTitle]);
  useEffect(() => {
    if (document) onChange(title);
  }, [document, title, onChange]);
}
