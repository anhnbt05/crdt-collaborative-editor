import { createHash } from 'node:crypto';
import * as Y from 'yjs';
import { documentFontId } from './documentSettings';
import { imageAlignment, imageWidth, isDocumentImageSource } from '../../../../shared/images';

const PROFILE_MAP = 'userProfiles';

function contentNode(node: Y.XmlElement | Y.XmlText | Y.XmlHook): unknown {
  if (node instanceof Y.XmlText) return ['text', node.toDelta()];
  if (node instanceof Y.XmlElement) {
    return ['element', node.nodeName, node.getAttributes(), node.toArray().map(contentNode)];
  }
  return ['hook', node.hookName, node.toJSON()];
}

export function contentHash(document: Y.Doc): string {
  // XML toString does not escape literal text, so it cannot distinguish text from formatting.
  const content = [document.getXmlFragment('default').toArray().map(contentNode), documentFontId(document)];
  const serialized = JSON.stringify(content, (_key, value) => {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    }
    return value;
  });
  return createHash('sha256').update(serialized).digest('hex');
}

export function authorNames(document: Y.Doc, ids: string[]): string[] {
  const profiles = document.getMap<string>(PROFILE_MAP);
  return ids.map((id) => profiles.get(id) || 'Người dùng không rõ');
}

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[character] ?? character,
  );
}

export function renderText(node: Y.XmlText, from = 0, to = Infinity): string {
  let offset = 0;
  return node
    .toDelta()
    .map((part: { insert: unknown; attributes?: Record<string, unknown> }) => {
      const text = String(part.insert);
      const start = Math.max(0, from - offset);
      const end = Math.min(text.length, to - offset);
      offset += text.length;
      if (end <= start) return '';
      let html = escapeHtml(text.slice(start, end));
      const marks = part.attributes ?? {};
      for (const [mark, tag] of [
        ['code', 'code'],
        ['bold', 'strong'],
        ['italic', 'em'],
        ['strike', 's'],
      ] as const) {
        if (marks[mark]) html = `<${tag}>${html}</${tag}>`;
      }
      const fontSize = marks.fontSize;
      const size =
        typeof fontSize === 'object' && fontSize !== null && 'size' in fontSize
          ? Number(fontSize.size)
          : Number(fontSize);
      if (Number.isInteger(size) && size >= 12 && size <= 24) {
        html = `<span style="font-size:${size}px">${html}</span>`;
      }
      return html;
    })
    .join('');
}

export function renderNode(node: Y.XmlElement | Y.XmlText | Y.XmlHook, childrenHtml?: string): string {
  if (node instanceof Y.XmlText) return renderText(node);
  if (!(node instanceof Y.XmlElement)) return '';
  if (node.nodeName === 'image') {
    const src = node.getAttribute('src');
    const align = imageAlignment(node.getAttribute('textAlign'));
    const width = imageWidth(node.getAttribute('width'));
    return isDocumentImageSource(src)
      ? `<img src="${escapeHtml(src)}" data-align="${align}" alt="${escapeHtml(String(node.getAttribute('alt') || ''))}"${width ? ` width="${width}"` : ''}>`
      : '';
  }
  const headingLevel = Number(node.getAttribute('level'));
  const tag =
    node.nodeName === 'heading'
      ? `h${Number.isInteger(headingLevel) && headingLevel >= 1 && headingLevel <= 6 ? headingLevel : 2}`
      : ((
          {
            paragraph: 'p',
            table: 'table',
            tableRow: 'tr',
            tableHeader: 'th',
            tableCell: 'td',
            bulletList: 'ul',
            orderedList: 'ol',
            listItem: 'li',
            blockquote: 'blockquote',
            codeBlock: 'pre',
            horizontalRule: 'hr',
            hardBreak: 'br',
          } as Record<string, string>
        )[node.nodeName] ?? 'div');
  if (tag === 'hr' || tag === 'br') return `<${tag}>`;
  const alignment = node.getAttribute('textAlign');
  const style =
    (tag === 'p' || node.nodeName === 'heading') &&
    (alignment === 'center' || alignment === 'right' || alignment === 'justify')
      ? ` style="text-align:${alignment}"`
      : '';
  const start = tag === 'ol' ? Number(node.getAttribute('start')) : 1;
  const numbering = Number.isSafeInteger(start) && start > 1 ? ` start="${start}"` : '';
  return `<${tag}${style}${numbering}>${
    childrenHtml ??
    node
      .toArray()
      .map((child) => renderNode(child))
      .join('')
  }</${tag}>`;
}

export function renderHistoryPreview(encodedSnapshot: Uint8Array): { html: string; fontId: string } {
  const document = new Y.Doc();
  try {
    Y.applyUpdate(document, encodedSnapshot);
    return {
      html: document
        .getXmlFragment('default')
        .toArray()
        .map((node) => renderNode(node))
        .join(''),
      fontId: documentFontId(document),
    };
  } finally {
    document.destroy();
  }
}
