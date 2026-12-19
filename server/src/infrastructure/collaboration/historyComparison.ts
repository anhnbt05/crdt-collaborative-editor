import * as Y from 'yjs';
import { renderNode } from './historyContent';
import { compareTextBlocks, markComparison } from './historyTextComparison';

type HistoryNode = Y.XmlElement | Y.XmlText | Y.XmlHook;

import { HistoryComparisonError } from '../../domain/historyErrors';

function blockContent(node: HistoryNode): unknown {
  if (node instanceof Y.XmlText)
    return node
      .toDelta()
      .map((part: { insert: unknown }) => {
        if (typeof part.insert !== 'string') throw new HistoryComparisonError('unsupported-content');
        return part.insert;
      })
      .join('');
  if (node instanceof Y.XmlElement && node.nodeName === 'image')
    return ['image', node.getAttribute('src'), node.getAttribute('alt')];
  if (
    !(node instanceof Y.XmlElement) ||
    ![
      'paragraph',
      'table',
      'tableRow',
      'tableHeader',
      'tableCell',
      'heading',
      'bulletList',
      'orderedList',
      'listItem',
      'blockquote',
      'codeBlock',
      'horizontalRule',
      'hardBreak',
    ].includes(node.nodeName)
  )
    throw new HistoryComparisonError('unsupported-content');
  return [node.nodeName, node.getAttribute('level'), node.getAttribute('start'), node.toArray().map(blockContent)];
}

function isContainer(node: HistoryNode): node is Y.XmlElement {
  return (
    node instanceof Y.XmlElement && ['bulletList', 'orderedList', 'listItem', 'blockquote',
      'table', 'tableRow', 'tableHeader', 'tableCell'].includes(node.nodeName)
  );
}

export function compareHistoryContent(from: Uint8Array, to: Uint8Array): { html: string; hasChanges: boolean } {
  const before = new Y.Doc();
  const after = new Y.Doc();
  let hasChanges = false;
  const changed = (node: HistoryNode, kind: 'added' | 'removed'): string => {
    hasChanges = true;
    if (isContainer(node) && node.length > 0)
      return renderNode(
        node,
        node
          .toArray()
          .map((child) => changed(child, kind))
          .join(''),
      );
    if (node instanceof Y.XmlText) return markComparison(renderNode(node), kind);
    if (node instanceof Y.XmlElement && ['paragraph', 'heading', 'codeBlock'].includes(node.nodeName))
      return renderNode(node, markComparison(node.toArray().map((child) => renderNode(child)).join(''), kind));
    return `<div class="comparison-block" data-change="${kind}">${renderNode(node)}</div>`;
  };
  const diff = (left: HistoryNode[], right: HistoryNode[]): string => {
    const leftKeys = left.map((node) => JSON.stringify(blockContent(node)));
    const rightKeys = right.map((node) => JSON.stringify(blockContent(node)));
    let prefix = 0;
    while (prefix < Math.min(left.length, right.length) && leftKeys[prefix] === rightKeys[prefix]) prefix += 1;
    let suffix = 0;
    while (
      suffix < Math.min(left.length, right.length) - prefix &&
      leftKeys[left.length - suffix - 1] === rightKeys[right.length - suffix - 1]
    )
      suffix += 1;
    if (prefix || suffix) {
      return (
        right
          .slice(0, prefix)
          .map((node) => renderNode(node))
          .join('') +
        diff(left.slice(prefix, left.length - suffix), right.slice(prefix, right.length - suffix)) +
        right
          .slice(right.length - suffix)
          .map((node) => renderNode(node))
          .join('')
      );
    }
    // shortcut: bound the quadratic table; use a linear-space diff if larger comparisons are needed.
    if ((left.length + 1) * (right.length + 1) > 1_000_000) throw new HistoryComparisonError('comparison-too-large');
    const lengths = Array.from({ length: left.length + 1 }, () => new Uint32Array(right.length + 1));
    for (let i = left.length - 1; i >= 0; i -= 1) {
      for (let j = right.length - 1; j >= 0; j -= 1) {
        lengths[i][j] =
          leftKeys[i] === rightKeys[j] ? lengths[i + 1][j + 1] + 1 : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
      }
    }
    let html = '';
    let i = 0;
    let j = 0;
    while (i < left.length || j < right.length) {
      if (i < left.length && j < right.length && leftKeys[i] === rightKeys[j]) {
        html += renderNode(right[j]);
        i += 1;
        j += 1;
      } else {
        const removed: HistoryNode[] = [];
        const added: HistoryNode[] = [];
        while (
          (i < left.length || j < right.length) &&
          !(i < left.length && j < right.length && leftKeys[i] === rightKeys[j])
        ) {
          if (i < left.length && (j === right.length || lengths[i + 1][j] >= lengths[i][j + 1]))
            removed.push(left[i++]);
          else added.push(right[j++]);
        }
        for (let k = 0; k < Math.max(removed.length, added.length); k += 1) {
          const old = removed[k];
          const next = added[k];
          if (
            old &&
            next &&
            isContainer(old) &&
            isContainer(next) &&
            old.nodeName === next.nodeName &&
            old.getAttribute('start') === next.getAttribute('start')
          ) {
            html += renderNode(next, diff(old.toArray(), next.toArray()));
          } else {
            const inline = old && next ? compareTextBlocks(old, next) : null;
            if (inline !== null) {
              hasChanges = true;
              html += inline;
            } else {
              if (old) html += changed(old, 'removed');
              if (next) html += changed(next, 'added');
            }
          }
        }
      }
    }
    return html;
  };
  try {
    Y.applyUpdate(before, from);
    Y.applyUpdate(after, to);
    const html = diff(before.getXmlFragment('default').toArray(), after.getXmlFragment('default').toArray());
    return { html, hasChanges };
  } finally {
    before.destroy();
    after.destroy();
  }
}
