import * as Y from 'yjs';
import { createHash } from 'node:crypto';
import { contentHash } from '../collaboration/historyContent';
import { documentTitle } from '../collaboration/documentTitle';
import type { AiDocumentChange } from '../../domain/aiDocumentMutation';
import { RequestError } from '../../domain/requestError';

/** Longest document the assistant contract can read. */
export const MAX_AI_TEXT = 100000;

interface Span {
  node: Y.XmlText;
  start: number;
  text: string;
}

export function documentText(document: Y.Doc) {
  const spans: Span[] = [];
  let text = '';
  function visit(node: Y.XmlElement | Y.XmlText | Y.XmlHook) {
    if (node instanceof Y.XmlText) {
      const value = node
        .toDelta()
        .map((part: { insert: unknown }) =>
          typeof part.insert === 'string' ? part.insert : '\uFFFC',
        )
        .join('');
      spans.push({ node, start: text.length, text: value });
      text += value;
    } else if (node instanceof Y.XmlElement) {
      if (node.nodeName === 'hardBreak') text += '\n';
      else node.toArray().forEach(visit);
      if (
        ['paragraph', 'heading', 'codeBlock', 'tableRow'].includes(
          node.nodeName,
        )
      )
        text += '\n';
    }
  }
  document.getXmlFragment('default').toArray().forEach(visit);
  return { text: text.endsWith('\n') ? text.slice(0, -1) : text, spans };
}

export function captureAiDocument(
  id: string,
  document: Y.Doc,
  generation: number,
) {
  const text = documentText(document).text;
  if (text.length > MAX_AI_TEXT) throw new RequestError(413, 'document_too_large');
  const title = documentTitle(document) || 'Tài liệu chưa đặt tên';
  const revision = createHash('sha256')
    .update(contentHash(document))
    .update(title)
    .update(String(generation))
    .update(Y.encodeStateVector(document))
    .digest('hex');
  return { id, title, text, revision };
}

export function changeAiDocument(document: Y.Doc, change: AiDocumentChange) {
  if (change.find_text !== undefined) {
    const { text, spans } = documentText(document);
    const from = text.indexOf(change.find_text);
    if (from < 0 || text.indexOf(change.find_text, from + 1) >= 0)
      throw new RequestError(409, 'replacement_must_match_exactly_once');
    const to = from + change.find_text.length;
    const span = spans.find(
      (item) => item.start <= from && item.start + item.text.length >= to,
    );
    if (!span) throw new RequestError(409, 'replacement_crosses_blocks');
    const at = from - span.start;
    const attributes = marksAt(span.node, at);
    span.node.delete(at, change.find_text.length);
    if (change.replacement)
      span.node.insert(at, change.replacement, attributes);
  }
  if (change.append_text !== undefined && change.append_text !== '') {
    const fragment = document.getXmlFragment('default');
    const paragraphs = change.append_text.split('\n').map((line) => {
      const paragraph = new Y.XmlElement('paragraph');
      const text = new Y.XmlText();
      if (line) text.insert(0, line);
      paragraph.insert(0, [text]);
      return paragraph;
    });
    fragment.insert(fragment.length, paragraphs);
  }
  if (change.title !== undefined)
    document.getMap('documentSettings').set('title', change.title.trim());
}

function marksAt(
  text: Y.XmlText,
  position: number,
): Record<string, unknown> | undefined {
  let at = 0;
  for (const part of text.toDelta()) {
    const length = typeof part.insert === 'string' ? part.insert.length : 1;
    if (at + length > position) return part.attributes;
    at += length;
  }
}
