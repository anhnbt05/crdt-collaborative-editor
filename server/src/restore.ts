import * as Y from 'yjs';
import { DEFAULT_FONT_ID, FONT_KEY, SETTINGS_MAP, documentFontId } from './documentSettings';

/** Restore the editor tree as a new CRDT edit so connected replicas receive the rollback. */
export function restoreEditorContent(document: Y.Doc, encodedSnapshot: Uint8Array): void {
  const snapshot = new Y.Doc();
  try {
    Y.applyUpdate(snapshot, encodedSnapshot);
    const source = snapshot.getXmlFragment('default');
    const destination = document.getXmlFragment('default');
    const fontId = documentFontId(snapshot);
    const replacement = source.toArray().map((node) => {
      if (!(node instanceof Y.XmlElement || node instanceof Y.XmlText)) {
        throw new Error('Unsupported XML node in history snapshot');
      }
      return node.clone();
    });
    document.transact(() => {
      if (destination.length > 0) destination.delete(0, destination.length);
      if (replacement.length > 0) destination.insert(0, replacement);
      const settings = document.getMap<string>(SETTINGS_MAP);
      if (fontId === DEFAULT_FONT_ID) settings.delete(FONT_KEY);
      else settings.set(FONT_KEY, fontId);
    }, 'history-restore');
  } finally {
    snapshot.destroy();
  }
}
