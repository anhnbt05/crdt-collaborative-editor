import type { JSONContent } from '@tiptap/core';
import * as Y from 'yjs';
import { yDocToProsemirrorJSON } from 'y-prosemirror';
import { readDraft, type DraftReference } from './localDraft';

export function draftContent(reference: DraftReference, liveDocument?: Y.Doc): Promise<JSONContent> {
  return readDraft(reference, liveDocument, (doc) => {
    // Read the raw fragment without mounting an editor that might normalize unknown nodes.
    const json = yDocToProsemirrorJSON(doc, 'default');
    if (!json.content.length && doc.share.has('content')) {
      json.content.push({ type: 'paragraph', content: [{ type: 'text', text: doc.getText('content').toString() }] });
    }
    return json;
  });
}

export function encodeDraftBackup(docName: string, reference: DraftReference, liveDocument?: Y.Doc): Promise<string> {
  return readDraft(reference, liveDocument, (document) => {
    let binary = '';
    for (const byte of Y.encodeStateAsUpdate(document)) binary += String.fromCharCode(byte);
    return JSON.stringify({ format: 'crdt-editor-backup-v1', docName, contract: reference.contract,
      restoreGeneration: reference.restoreGeneration ?? null, update: btoa(binary) });
  });
}
