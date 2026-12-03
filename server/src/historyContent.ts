import { createHash } from 'node:crypto';
import * as Y from 'yjs';
import { DEFAULT_FONT_ID, documentFontId } from './documentSettings';

const PROFILE_MAP = 'userProfiles';

export function contentHash(document: Y.Doc): string {
  const hash = createHash('sha256').update(document.getXmlFragment('default').toString());
  const fontId = documentFontId(document);
  if (fontId !== DEFAULT_FONT_ID) hash.update('\0').update(fontId);
  return hash.digest('hex');
}

export function authorNames(document: Y.Doc, ids: string[]): string[] {
  const profiles = document.getMap<string>(PROFILE_MAP);
  return ids.map((id) => profiles.get(id) || 'Người dùng không rõ');
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character] ?? character);
}

function renderText(node: Y.XmlText): string {
  return node.toDelta().map((part: { insert: unknown; attributes?: Record<string, unknown> }) => {
    let html = escapeHtml(String(part.insert));
    const marks = part.attributes ?? {};
    for (const [mark, tag] of [['code', 'code'], ['bold', 'strong'], ['italic', 'em'], ['strike', 's']] as const) {
      if (marks[mark]) html = `<${tag}>${html}</${tag}>`;
    }
    const fontSize = marks.fontSize;
    const size = typeof fontSize === 'object' && fontSize !== null && 'size' in fontSize
      ? Number(fontSize.size)
      : Number(fontSize);
    if (Number.isInteger(size) && size >= 12 && size <= 24) {
      html = `<span style="font-size:${size}px">${html}</span>`;
    }
    return html;
  }).join('');
}

function renderNode(node: Y.XmlElement | Y.XmlText | Y.XmlHook): string {
  if (node instanceof Y.XmlText) return renderText(node);
  if (!(node instanceof Y.XmlElement)) return '';
  const tag = node.nodeName === 'heading'
    ? (String(node.getAttribute('level')) === '1' ? 'h1' : 'h2')
    : ({
      paragraph: 'p', bulletList: 'ul', orderedList: 'ol', listItem: 'li',
      blockquote: 'blockquote', codeBlock: 'pre', horizontalRule: 'hr', hardBreak: 'br',
    } as Record<string, string>)[node.nodeName] ?? 'div';
  if (tag === 'hr' || tag === 'br') return `<${tag}>`;
  const alignment = node.getAttribute('textAlign');
  const style = (tag === 'p' || tag === 'h1' || tag === 'h2') &&
    (alignment === 'center' || alignment === 'right' || alignment === 'justify')
    ? ` style="text-align:${alignment}"`
    : '';
  return `<${tag}${style}>${node.toArray().map(renderNode).join('')}</${tag}>`;
}

export function renderHistoryPreview(encodedSnapshot: Uint8Array): { html: string; fontId: string } {
  const document = new Y.Doc();
  try {
    Y.applyUpdate(document, encodedSnapshot);
    return {
      html: document.getXmlFragment('default').toArray().map(renderNode).join(''),
      fontId: documentFontId(document),
    };
  } finally {
    document.destroy();
  }
}
