import * as Y from 'yjs';
import { renderNode, renderText } from './historyContent';

type HistoryNode = Y.XmlElement | Y.XmlText | Y.XmlHook;
type Change = 'same' | 'removed' | 'added';

export function markComparison(html: string, kind: Exclude<Change, 'same'>): string {
  const tag = kind === 'removed' ? 'del' : 'ins';
  return `<${tag} data-change="${kind}">${html}</${tag}>`;
}

function textBlock(node: HistoryNode): node is Y.XmlElement {
  return node instanceof Y.XmlElement
    && ['paragraph', 'heading', 'codeBlock'].includes(node.nodeName)
    && node.toArray().every((child) => child instanceof Y.XmlText
      || child instanceof Y.XmlElement && child.nodeName === 'hardBreak');
}

function blockText(node: Y.XmlElement): string {
  return node.toArray().map((child) => child instanceof Y.XmlText
    ? child.toDelta().map((part: { insert: unknown }) => String(part.insert)).join('') : '\n').join('');
}

/** Render a text range with its original marks and explicit line breaks. */
function renderRange(node: Y.XmlElement, from: number, to: number): string {
  let offset = 0;
  return node.toArray().map((child) => {
    const length = child instanceof Y.XmlText ? child.length : 1;
    const start = Math.max(0, from - offset);
    const end = Math.min(length, to - offset);
    offset += length;
    if (end <= start) return '';
    return child instanceof Y.XmlText ? renderText(child, start, end) : '<br>';
  }).join('');
}

const words = new Intl.Segmenter('vi', { granularity: 'word' });

/** Compare compatible text blocks without changing the stored document or its schema. */
export function compareTextBlocks(before: HistoryNode, after: HistoryNode): string | null {
  if (!textBlock(before) || !textBlock(after) || before.nodeName !== after.nodeName
    || before.getAttribute('level') !== after.getAttribute('level')) return null;
  const left = Array.from(words.segment(blockText(before)), (part) => part.segment);
  const right = Array.from(words.segment(blockText(after)), (part) => part.segment);
  let prefix = 0;
  while (prefix < Math.min(left.length, right.length) && left[prefix] === right[prefix]) prefix += 1;
  let suffix = 0;
  while (suffix < Math.min(left.length, right.length) - prefix
    && left[left.length - suffix - 1] === right[right.length - suffix - 1]) suffix += 1;
  const oldWords = left.slice(prefix, left.length - suffix);
  const newWords = right.slice(prefix, right.length - suffix);
  const ranges: Array<{ kind: Change; length: number }> = [];
  const append = (kind: Change, length: number) => {
    if (!length) return;
    const last = ranges.at(-1);
    if (last?.kind === kind) last.length += length;
    else ranges.push({ kind, length });
  };
  append('same', right.slice(0, prefix).join('').length);
  // Keep long paragraphs bounded too. A large changed middle remains one replacement.
  if ((oldWords.length + 1) * (newWords.length + 1) > 1_000_000) {
    append('removed', oldWords.join('').length);
    append('added', newWords.join('').length);
  } else {
    const lengths = Array.from({ length: oldWords.length + 1 }, () => new Uint32Array(newWords.length + 1));
    for (let i = oldWords.length - 1; i >= 0; i -= 1) {
      for (let j = newWords.length - 1; j >= 0; j -= 1) {
        lengths[i][j] = oldWords[i] === newWords[j]
          ? lengths[i + 1][j + 1] + 1 : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < oldWords.length || j < newWords.length) {
      if (i < oldWords.length && j < newWords.length && oldWords[i] === newWords[j]) {
        append('same', newWords[j++].length);
        i += 1;
      } else if (i < oldWords.length && (j === newWords.length || lengths[i + 1][j] >= lengths[i][j + 1])) {
        append('removed', oldWords[i++].length);
      } else append('added', newWords[j++].length);
    }
  }
  append('same', right.slice(right.length - suffix).join('').length);
  let oldOffset = 0;
  let newOffset = 0;
  const html = ranges.map(({ kind, length }) => {
    const removed = kind === 'removed';
    const offset = removed ? oldOffset : newOffset;
    const content = renderRange(removed ? before : after, offset, offset + length);
    if (kind !== 'added') oldOffset += length;
    if (!removed) newOffset += length;
    return kind === 'same' ? content : markComparison(content, kind);
  }).join('');
  return renderNode(after, html);
}
