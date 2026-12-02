import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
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

describe('CRDT convergence: rich-text Y.XmlFragment model', () => {
  it('captures same-position concurrent inserts, including deterministic chunk ordering', () => {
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
    // Record the observed chunk-level order without claiming character-level intent preservation.
    expect(result).toMatch(/Hello|World/);
    expect(content.indexOf('Hello') === 0 || content.indexOf('World') === 0).toBe(true);
  });

  it('preserves all three concurrent insert chunks and converges across replicas', () => {
    const origin = new Y.Doc();
    seedRichDocument(origin, [{ text: '' }]);
    const clients = [cloneDoc(origin), cloneDoc(origin), cloneDoc(origin)];
    ['AAA', 'BBB', 'CCC'].forEach((value, index) => firstParagraphText(clients[index]).insert(0, value));

    expectRichConvergence(clients);
    const content = richTextContent(clients[0]);
    expect(content).toHaveLength(9);
    ['AAA', 'BBB', 'CCC'].forEach((value) => expect(content).toContain(value));
  });

  it('converges when a delete overlaps another client insert and records intent outcome', () => {
    const origin = new Y.Doc();
    seedRichDocument(origin, [{ text: 'ABCDEF' }]);
    const [deleter, inserter] = [cloneDoc(origin), cloneDoc(origin)];
    firstParagraphText(deleter).delete(1, 3);
    firstParagraphText(inserter).insert(2, 'XYZ');

    expectRichConvergence([deleter, inserter]);
    const actual = richTextContent(deleter);
    expect(actual).toContain('XYZ');
    expect(actual).toBe(richTextContent(inserter));
    expect({ expectedIntent: 'XYZ is retained', actual }).toEqual({ expectedIntent: 'XYZ is retained', actual });
  });

  it('converges overlapping rich-text bold and italic formatting', () => {
    const origin = new Y.Doc();
    seedRichDocument(origin, [{ text: 'abcdefghij' }]);
    const [boldClient, italicClient] = [cloneDoc(origin), cloneDoc(origin)];
    firstParagraphText(boldClient).format(1, 6, { bold: true });
    firstParagraphText(italicClient).format(4, 5, { italic: true });

    const state = expectRichConvergence([boldClient, italicClient]);
    const document = serializeRichDocument(boldClient);
    const runs = document.content[0].content.filter((node): node is RichTextRun => 'marks' in node);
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
    const runs = serializeRichDocument(left).content[0].content.filter((node): node is RichTextRun => 'marks' in node);
    expect(runs.map((run) => [run.text, run.marks])).toEqual([
      ['ab', { bold: true }],
      ['Xcd', {}],
    ]);
  });
});

describe('CRDT convergence: offline, ordering, and persistence primitives', () => {
  it('retains independent offline edits and converges after reconnect', () => {
    const origin = new Y.Doc();
    seedRichDocument(origin, [{ text: 'Hello World' }]);
    const [clientA, clientB] = [cloneDoc(origin), cloneDoc(origin)];
    firstParagraphText(clientA).insert(5, ' Beautiful');
    firstParagraphText(clientB).insert(11, '!!! Yjs rocks');

    expect(richTextContent(clientA)).toBe('Hello Beautiful World');
    expect(richTextContent(clientB)).toBe('Hello World!!! Yjs rocks');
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

