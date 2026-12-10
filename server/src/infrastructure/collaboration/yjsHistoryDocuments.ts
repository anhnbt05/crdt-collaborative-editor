import * as Y from 'yjs';
import type { HistoryDocuments } from '../../application/ports/historyDocuments';
import { authorNames, contentHash, renderHistoryPreview } from './historyContent';
import { documentFontId, DEFAULT_FONT_ID } from './documentSettings';
import { restoreEditorContent } from './restore';
import { compareHistoryContent } from './historyComparison';

export const yjsHistoryDocuments: HistoryDocuments<Y.Doc> = {
  create: () => new Y.Doc(),
  apply: (document, update, origin) => Y.applyUpdate(document, update, origin),
  encode: Y.encodeStateAsUpdate,
  destroy: (document) => document.destroy(),
  observeTransactions: (document, listener) => {
    document.on('afterTransaction', listener);
  },
  contentHash,
  hasContent: (document) =>
    document.getXmlFragment('default').length > 0 || documentFontId(document) !== DEFAULT_FONT_ID,
  fontId: documentFontId,
  authorNames,
  preview: renderHistoryPreview,
  restore: restoreEditorContent,
  compare: compareHistoryContent,
};
