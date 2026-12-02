import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  createParagraph,
  firstParagraph,
  firstParagraphText,
  normalizedRichDocument,
  richTextContent,
  seedRichDocument,
  serializeRichDocument,
  synchronizeUntilEqual,
  RichTextRun,
} from './crdt-structure';

function cloneDoc(source: Y.Doc): Y.Doc {
  const clone = new Y.Doc();
  Y.applyUpdate(clone, Y.encodeStateAsUpdate(source));
  return clone;
}

function expectRichConvergence(docs: Y.Doc[]): string {
  expect(synchronizeUntilEqual(docs)).toBe(true);
  const states = docs.map((doc) => normalizedRichDocument(doc));
  expect(new Set(states).size).toBe(1);
  return states[0];
}

function paragraphRuns(doc: Y.Doc): RichTextRun[] {
  return serializeRichDocument(doc).content[0].content.filter((node): node is RichTextRun => 'marks' in node);
}

describe('CRDT convergence: insert operations (Y.XmlFragment)', () => {
  it('captures same-position concurrent chunk inserts deterministically', () => {
    const origin = new Y.Doc();
    seedRichDocument(origin, [{ text: 'base' }]);
    const clients = [cloneDoc(origin), cloneDoc(origin)];

    firstParagraphText(clients[0]).insert(0, 'Hello');
    firstParagraphText(clients[1]).insert(0, 'World');

    const result = expectRichConvergence(clients);
    const content = richTextContent(clients[0]);
    expect(content).toContain('Hello');
    expect(content).toContain('World');
    expect(content).toContain('base');
    expect(result).toMatch(/Hello|World/);
    expect(content.indexOf('Hello') === 0 || content.indexOf('World') === 0).toBe(true);
  });

  it('preserves all three concurrent insert chunks across 3 replicas', () => {
    const origin = new Y.Doc();
    seedRichDocument(origin, [{ text: '' }]);
    const clients = [cloneDoc(origin), cloneDoc(origin), cloneDoc(origin)];
    ['AAA', 'BBB', 'CCC'].forEach((value, index) => firstParagraphText(clients[index]).insert(0, value));

    expectRichConvergence(clients);
    const content = richTextContent(clients[0]);
    expect(content).toHaveLength(9);
    ['AAA', 'BBB', 'CCC'].forEach((value) => expect(content).toContain(value));
  });

  it('converges when two clients insert at distinct offsets (start, middle, end)', () => {
    const origin = new Y.Doc();
    seedRichDocument(origin, [{ text: 'MIDDLE' }]);
    const [a, b, c] = [cloneDoc(origin), cloneDoc(origin), cloneDoc(origin)];

    firstParagraphText(a).insert(0, 'START-');
    firstParagraphText(b).insert(3, '-IN-');
    firstParagraphText(c).insert(6, '-END');

    expectRichConvergence([a, b, c]);
    expect(richTextContent(a)).toBe('START-MID-IN-DLE-END');
  });

  it('handles Vietnamese Unicode diacritics and UTF-16 emoji surrogate pairs cleanly', () => {
    const origin = new Y.Doc();
    seedRichDocument(origin, [{ text: 'Xin chào 🚀 thế giới' }]);
    const [a, b] = [cloneDoc(origin), cloneDoc(origin)];

    const baseText = firstParagraphText(origin).toString();
    const rocketIdx = baseText.indexOf('🚀');
    firstParagraphText(a).insert(rocketIdx + 2, '✨');
    firstParagraphText(b).insert(baseText.length, ' Việt Nam');

    expectRichConvergence([a, b]);
    expect(richTextContent(a)).toBe('Xin chào 🚀✨ thế giới Việt Nam');
  });

  it('converges when two clients insert new paragraphs concurrently', () => {
    const origin = new Y.Doc();
    seedRichDocument(origin, [{ text: 'Intro' }]);
    const [a, b] = [cloneDoc(origin), cloneDoc(origin)];

    a.getXmlFragment('default').insert(1, [createParagraph('Section A')]);
    b.getXmlFragment( 'default').insert(1, [createParagraph('Section B')]);

    expectRichConvergence([a, b]);
    const serialized = serializeRichDocument(a);
    expect(serialized.content).toHaveLength(3);
  });

  it('converges when two clients type char-by-char with cursor jumps (interleaving case)', () => {
    const origin = new Y.Doc();
    seedRichDocument(origin, [{ text: '12345' }]);
    const [a, b] = [cloneDoc(origin), cloneDoc(origin)];

    // Client A inserts backward-to-forward while Client B inserts at overlapping indices.
    firstParagraphText(a).insert(2, 'A');
    firstParagraphText(a).insert(1, 'B');
    firstParagraphText(b).insert(2, 'X');
    firstParagraphText(b).insert(1, 'Y');

    expectRichConvergence([a, b]);
    const finalText = richTextContent(a);
    ['1', '2', '3', '4', '5', 'A', 'B', 'X', 'Y'].forEach((ch) => expect(finalText).toContain(ch));
  });
});

describe('CRDT convergence: delete & edit/replace operations', () => {
  it('converges when a delete overlaps another client insert and preserves inserted text', () => {
    const origin = new Y.Doc();
    seedRichDocument(origin, [{ text: 'ABCDEF' }]);
    const [deleter, inserter] = [cloneDoc(origin), cloneDoc(origin)];
    firstParagraphText(deleter).delete(1, 3);
    firstParagraphText(inserter).insert(2, 'XYZ');

    expectRichConvergence([deleter, inserter]);
    expect(richTextContent(deleter)).toBe('AXYZEF');
  });

  it('converges overlapping range deletions to the union of deleted characters', () => {
    const origin = new Y.Doc();
    seedRichDocument(origin, [{ text: 'ABCDEFGH' }]);
    const [a, b] = [cloneDoc(origin), cloneDoc(origin)];

    firstParagraphText(a).delete(1, 4); // BCDE
    firstParagraphText(b).delete(3, 4); // DEFG

    expectRichConvergence([a, b]);
    expect(richTextContent(a)).toBe('AH');
  });

  it('retains concurrent insertions even when another client deletes the entire paragraph text', () => {
    const origin = new Y.Doc();
    seedRichDocument(origin, [{ text: 'Old sentence.' }]);
    const [wiper, editor] = [cloneDoc(origin), cloneDoc(origin)];

    firstParagraphText(wiper).delete(0, firstParagraphText(wiper).length);
    firstParagraphText(editor).insert(4, 'kept ');

    expectRichConvergence([wiper, editor]);
    expect(richTextContent(wiper)).toBe('kept ');
  });

  it('converges when two clients replace the exact same word concurrently (semantic conflict)', () => {
    const origin = new Y.Doc();
    seedRichDocument(origin, [{ text: 'The cat sleeps' }]);
    const [a, b] = [cloneDoc(origin), cloneDoc(origin)];

    // A replaces "cat" with "dog", B replaces "cat" with "fox"
    firstParagraphText(a).delete(4, 3);
    firstParagraphText(a).insert(4, 'dog');
    firstParagraphText(b).delete(4, 3);
    firstParagraphText(b).insert(4, 'fox');

    expectRichConvergence([a, b]);
    const finalText = richTextContent(a);
    expect(finalText).toContain('The ');
    expect(finalText).toContain(' sleeps');
    expect(finalText).toContain('dog');
    expect(finalText).toContain('fox');
  });

  it('converges when a formatted paragraph is deleted while another client edits an adjacent paragraph', () => {
    const origin = new Y.Doc();
    seedRichDocument(origin, [
      { text: 'First', marks: { bold: true } },
      { text: 'Second', marks: { italic: true } },
    ]);
    const [a, b] = [cloneDoc(origin), cloneDoc(origin)];

    a.getXmlFragment('default').delete(0, 1);
    const bSecond = b.getXmlFragment('default').toArray()[1] as Y.XmlElement;
    const bText = bSecond.toArray()[0] as Y.XmlText;
    bText.insert(6, ' updated');

    expectRichConvergence([a, b]);
    expect(richTextContent(a)).toBe('Second updated');
  });

  it('isolates per-client undo so undoing A does not revert concurrent edits from B', () => {
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    seedRichDocument(docA, [{ text: 'Base ' }]);
    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));

    const fragmentA = docA.getXmlFragment('default');
    const undoA = new Y.UndoManager(fragmentA, { trackedOrigins: new Set(['local-a']) });

    docA.transact(() => {
      firstParagraphText(docA).insert(5, 'Alpha ');
    }, 'local-a');
    docB.transact(() => {
      firstParagraphText(docB).insert(5, 'Beta');
    }, 'local-b');

    expectRichConvergence([docA, docB]);
    expect(richTextContent(docA)).toContain('Alpha');
    expect(richTextContent(docA)).toContain('Beta');

    undoA.undo();
    expectRichConvergence([docA, docB]);
    expect(richTextContent(docA)).not.toContain('Alpha');
    expect(richTextContent(docA)).toContain('Beta');

    undoA.redo();
    expectRichConvergence([docA, docB]);
    expect(richTextContent(docA)).toContain('Alpha');
    expect(richTextContent(docA)).toContain('Beta');
    undoA.destroy();
  });
});

describe('CRDT convergence: rich-text formatting & block structures', () => {
  it('converges overlapping rich-text bold and italic formatting', () => {
    const origin = new Y.Doc();
    seedRichDocument(origin, [{ text: 'abcdefghij' }]);
    const [boldClient, italicClient] = [cloneDoc(origin), cloneDoc(origin)];
    firstParagraphText(boldClient).format(1, 6, { bold: true });
    firstParagraphText(italicClient).format(4, 5, { italic: true });

    const state = expectRichConvergence([boldClient, italicClient]);
    const runs = paragraphRuns(boldClient);
    expect(runs.some((run) => run.marks.bold === true)).toBe(true);
    expect(runs.some((run) => run.marks.italic === true)).toBe(true);
    expect(runs.some((run) => run.marks.bold === true && run.marks.italic === true)).toBe(true);
    expect(state).toBe(normalizedRichDocument(italicClient));
  });

  it('normalizes boundary insertions at a formatted span identically', () => {
    const origin = new Y.Doc();
    seedRichDocument(origin, [{ text: 'abcd' }]);
    const [left, right] = [cloneDoc(origin), cloneDoc(origin)];
    firstParagraphText(left).format(0, 2, { bold: true });
    firstParagraphText(right).insert(2, 'X');
    firstParagraphText(right).format(0, 2, { bold: true });

    expectRichConvergence([left, right]);
    expect(paragraphRuns(left).map((run) => [run.text, run.marks])).toEqual([
      ['ab', { bold: true }],
      ['Xcd', {}],
    ]);
  });

  it('converges when insertion meets the right edge of a concurrent bold span', () => {
    const origin = new Y.Doc();
    seedRichDocument(origin, [{ text: 'abcd' }]);
    const [formatter, inserter] = [cloneDoc(origin), cloneDoc(origin)];

    firstParagraphText(formatter).format(0, 2, { bold: true });
    firstParagraphText(inserter).insert(2, 'X');

    expectRichConvergence([formatter, inserter]);
    const runs = paragraphRuns(formatter);
    expect(richTextContent(formatter)).toBe('abXcd');
    expect(runs[0].text.startsWith('ab')).toBe(true);
    expect(runs[0].marks.bold).toBe(true);
    expect(runs.at(-1)?.text.endsWith('cd')).toBe(true);
    expect(runs.at(-1)?.marks.bold).toBeUndefined();
  });

  it('resolves conflicting bold true vs bold false toggles deterministically', () => {
    const origin = new Y.Doc();
    seedRichDocument(origin, [{ text: 'abcdefghij' }]);
    const [setter, clearer] = [cloneDoc(origin), cloneDoc(origin)];

    firstParagraphText(setter).format(0, 6, { bold: true });
    firstParagraphText(clearer).format(2, 4, { bold: false });

    expectRichConvergence([setter, clearer]);
    expect(paragraphRuns(setter)).toEqual(paragraphRuns(clearer));
  });

  it('converges when one client formats a range while another deletes part of that range', () => {
    const origin = new Y.Doc();
    seedRichDocument(origin, [{ text: 'FormattingTarget' }]);
    const [formatter, deleter] = [cloneDoc(origin), cloneDoc(origin)];

    firstParagraphText(formatter).format(0, 10, { italic: true });
    firstParagraphText(deleter).delete(3, 5); // deletes "matti"

    expectRichConvergence([formatter, deleter]);
    expect(richTextContent(formatter)).toBe('ForngTarget');
    const runs = paragraphRuns(formatter);
    expect(runs[0].marks.italic).toBe(true);
  });

  it('converges block-level heading attributes updated concurrently with inline text formatting', () => {
    const origin = new Y.Doc();
    seedRichDocument(origin, [{ text: 'Chapter Title' }]);
    const [headingClient, styleClient] = [cloneDoc(origin), cloneDoc(origin)];

    firstParagraph(headingClient).setAttribute('level', '1');
    firstParagraphText(styleClient).format(0, 7, { bold: true });
    firstParagraphText(styleClient).insert(13, ' One');

    expectRichConvergence([headingClient, styleClient]);
    const serialized = serializeRichDocument(headingClient);
    expect(serialized.content[0].attrs.level).toBe('1');
    expect(richTextContent(headingClient)).toBe('Chapter Title One');
  });
});

describe('CRDT convergence: offline, ordering, and persistence primitives', () => {
  it('retains independent offline edits across multiple rounds and converges after reconnect', () => {
    const origin = new Y.Doc();
    seedRichDocument(origin, [{ text: 'Hello World' }]);
    const [clientA, clientB] = [cloneDoc(origin), cloneDoc(origin)];

    firstParagraphText(clientA).insert(5, ' Beautiful');
    firstParagraphText(clientB).insert(11, '!!! Yjs rocks');
    expectRichConvergence([clientA, clientB]);

    firstParagraphText(clientA).format(6, 9, { bold: true });
    firstParagraphText(clientB).delete(0, 6);
    expectRichConvergence([clientA, clientB]);

    expect(richTextContent(clientA)).toContain('Beautiful');
    expect(richTextContent(clientA)).toContain('Yjs rocks');
  });

  it('is idempotent for shuffled and duplicate binary updates', () => {
    const source = new Y.Doc();
    seedRichDocument(source, [{ text: 'ABC' }]);
    const updates: Uint8Array[] = [];
    const text = firstParagraphText(source);
    text.insert(3, 'D');
    updates.push(Y.encodeStateAsUpdate(source));
    text.format(0, 2, { bold: true });
    updates.push(Y.encodeStateAsUpdate(source));
    text.insert(1, 'X');
    updates.push(Y.encodeStateAsUpdate(source));

    const target = new Y.Doc();
    [...updates].reverse().forEach((update) => Y.applyUpdate(target, update));
    Y.applyUpdate(target, updates[1]);
    Y.applyUpdate(target, updates[0]);
    expect(normalizedRichDocument(target)).toBe(normalizedRichDocument(source));
  });

  it('uses exact normalized structural state rather than text-only equality', () => {
    const plain = new Y.Doc();
    const formatted = new Y.Doc();
    seedRichDocument(plain, [{ text: 'same' }]);
    seedRichDocument(formatted, [{ text: 'same' }]);
    firstParagraphText(formatted).format(0, 4, { bold: true });

    expect(richTextContent(plain)).toBe(richTextContent(formatted));
    expect(normalizedRichDocument(plain)).not.toBe(normalizedRichDocument(formatted));
  });

  it('replays a full encoded rich-text state without loss', () => {
    const source = new Y.Doc();
    seedRichDocument(source, [
      { text: 'Persistent data', marks: { bold: true } },
      { text: 'second paragraph', marks: { italic: true } },
    ]);
    const restored = new Y.Doc();
    Y.applyUpdate(restored, Y.encodeStateAsUpdate(source));
    expect(normalizedRichDocument(restored)).toBe(normalizedRichDocument(source));
  });

  it('supports a Y.Text baseline while rich text remains the verification model', () => {
    const rich = new Y.Doc();
    seedRichDocument(rich, [{ text: 'baseline' }]);
    const baseline = new Y.Doc();
    baseline.getText('content').insert(0, 'baseline');
    expect(richTextContent(rich)).toBe(baseline.getText('content').toString());
    firstParagraphText(rich).format(0, 8, { italic: true });
    expect(normalizedRichDocument(rich)).not.toBe(baseline.getText('content').toString());
  });
});
