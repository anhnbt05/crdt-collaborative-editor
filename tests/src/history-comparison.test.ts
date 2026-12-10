import * as Y from 'yjs';
import { expect, it } from 'vitest';
import { compareHistoryContent } from '../../server/src/infrastructure/collaboration/historyComparison';
import { createParagraph, seedRichDocument } from './crdt-structure';

it('compares whole blocks in the requested direction without losing repeated paragraphs or Unicode', () => {
  const from = new Y.Doc();
  const to = new Y.Doc();
  try {
    seedRichDocument(from, [{ text: 'Lặp' }, { text: 'Cũ 👩🏽‍💻' }, { text: 'Lặp' }]);
    seedRichDocument(to, [{ text: 'Lặp' }, { text: 'Mới e\u0301 <script>' }, { text: 'Lặp' }]);
    const result = compareHistoryContent(Y.encodeStateAsUpdate(from), Y.encodeStateAsUpdate(to));
    expect(result.hasChanges).toBe(true);
    expect(result.html.match(/<p>Lặp<\/p>/g)).toHaveLength(2);
    expect(result.html).toContain('data-change="removed"');
    expect(result.html).toContain('− Đã xóa');
    expect(result.html).toContain('<p>Cũ 👩🏽‍💻</p>');
    expect(result.html).toContain('+ Đã thêm');
    expect(result.html).toContain('<p>Mới e\u0301 &lt;script&gt;</p>');
    expect(result.html.indexOf('Cũ')).toBeLessThan(result.html.indexOf('Mới'));
    const reversed = compareHistoryContent(Y.encodeStateAsUpdate(to), Y.encodeStateAsUpdate(from));
    expect(reversed.html.indexOf('Mới')).toBeLessThan(reversed.html.indexOf('Cũ'));
  } finally { from.destroy(); to.destroy(); }
});

it('treats split formatting runs as equal text and keeps empty paragraphs', () => {
  const from = new Y.Doc();
  const to = new Y.Doc();
  try {
    seedRichDocument(from, [{ text: 'Cùng văn bản' }, { text: '' }]);
    seedRichDocument(to, [{ text: 'Cùng văn bản' }, { text: '' }]);
    const paragraph = to.getXmlFragment('default').get(0) as Y.XmlElement;
    (paragraph.get(0) as Y.XmlText).format(0, 4, { bold: {} });
    const result = compareHistoryContent(Y.encodeStateAsUpdate(from), Y.encodeStateAsUpdate(to));
    expect(result.hasChanges).toBe(false);
    expect(result.html).toContain('<strong>Cùng</strong> văn bản');
    expect(result.html).toContain('<p></p>');
  } finally { from.destroy(); to.destroy(); }
});

it('diffs one list item while preserving numbering, nested lists and unchanged headings', () => {
  const documents = ['Mục cũ', 'Mục mới'].map((value) => {
    const doc = new Y.Doc();
    const heading = new Y.XmlElement('heading');
    heading.setAttribute('level', '2');
    const headingText = new Y.XmlText();
    headingText.insert(0, 'Tiêu đề');
    heading.insert(0, [headingText]);
    const list = new Y.XmlElement('orderedList');
    list.setAttribute('start', '3');
    const first = new Y.XmlElement('listItem');
    first.insert(0, [createParagraph('Giữ nguyên')]);
    const second = new Y.XmlElement('listItem');
    const nested = new Y.XmlElement('bulletList');
    const nestedItem = new Y.XmlElement('listItem');
    nestedItem.insert(0, [createParagraph('Lồng nhau')]);
    nested.insert(0, [nestedItem]);
    second.insert(0, [createParagraph(value), nested]);
    list.insert(0, [first, second]);
    doc.getXmlFragment('default').insert(0, [heading, list]);
    return doc;
  });
  try {
    const result = compareHistoryContent(...documents.map((doc) => Y.encodeStateAsUpdate(doc)) as [Uint8Array, Uint8Array]);
    expect(result.html).toContain('<h2>Tiêu đề</h2>');
    expect(result.html).toContain('<ol start="3">');
    expect(result.html.match(/Giữ nguyên/g)).toHaveLength(1);
    expect(result.html.match(/Lồng nhau/g)).toHaveLength(1);
    expect(result.html.match(/data-change=/g)).toHaveLength(2);
    expect(result.html).toContain('<ul><li><p>Lồng nhau</p></li></ul>');
  } finally { documents.forEach((doc) => doc.destroy()); }
});

it('compares empty sources and added or removed empty blocks without treating them as missing data', () => {
  const empty = new Y.Doc();
  const paragraph = new Y.Doc();
  try {
    seedRichDocument(paragraph, [{ text: '' }]);
    const from = Y.encodeStateAsUpdate(empty);
    const to = Y.encodeStateAsUpdate(paragraph);
    expect(compareHistoryContent(from, from)).toEqual({ html: '', hasChanges: false });
    expect(compareHistoryContent(from, to)).toMatchObject({ hasChanges: true });
    expect(compareHistoryContent(to, from).html).toContain('data-change="removed"');
    expect(compareHistoryContent(from, to).html).toContain('<p></p>');
  } finally { empty.destroy(); paragraph.destroy(); }
});

it('bounds the work for a large comparison with a clear error', () => {
  const doc = new Y.Doc();
  const other = new Y.Doc();
  try {
    seedRichDocument(doc, Array.from({ length: 1000 }, (_, i) => ({ text: String(i) })));
    seedRichDocument(other, Array.from({ length: 1000 }, (_, i) => ({ text: `different ${i}` })));
    const state = Y.encodeStateAsUpdate(doc);
    expect(compareHistoryContent(state, state).hasChanges).toBe(false);
    expect(() => compareHistoryContent(state, Y.encodeStateAsUpdate(other))).toThrow('comparison-too-large');
  } finally { doc.destroy(); other.destroy(); }
});

it('keeps deeply nested content readable without recursively escaping comparison keys', () => {
  const doc = new Y.Doc();
  try {
    let node = createParagraph('Lồng sâu');
    for (let depth = 0; depth < 40; depth += 1) {
      const quote = new Y.XmlElement('blockquote');
      quote.insert(0, [node]);
      node = quote;
    }
    doc.getXmlFragment('default').insert(0, [node]);
    const state = Y.encodeStateAsUpdate(doc);
    const result = compareHistoryContent(state, state);
    expect(result.hasChanges).toBe(false);
    expect(result.html.match(/<blockquote>/g)).toHaveLength(40);
    expect(result.html).toContain('<p>Lồng sâu</p>');
  } finally { doc.destroy(); }
});

it.each([1, 2, 3, 4, 5, 6])('preserves heading level %i and alignment for equal sources', (level) => {
  const doc = new Y.Doc();
  try {
    const heading = new Y.XmlElement('heading');
    heading.setAttribute('level', String(level));
    heading.setAttribute('textAlign', 'center');
    const text = new Y.XmlText();
    text.insert(0, 'Tiêu đề');
    heading.insert(0, [text]);
    doc.getXmlFragment('default').insert(0, [heading]);
    const state = Y.encodeStateAsUpdate(doc);
    expect(compareHistoryContent(state, state)).toEqual({
      html: `<h${level} style="text-align:center">Tiêu đề</h${level}>`, hasChanges: false,
    });
  } finally { doc.destroy(); }
});

it('rejects unsupported nodes instead of reporting equal or empty content', () => {
  const documents = ['old.png', 'new.png'].map((src) => {
    const doc = new Y.Doc();
    const image = new Y.XmlElement('unsupported-widget');
    image.setAttribute('src', src);
    const quote = new Y.XmlElement('blockquote');
    quote.insert(0, [image]);
    doc.getXmlFragment('default').insert(0, [quote]);
    return doc;
  });
  try {
    const [from, to] = documents.map((doc) => Y.encodeStateAsUpdate(doc));
    expect(() => compareHistoryContent(from, to)).toThrowError(expect.objectContaining({ reason: 'unsupported-content' }));
    expect(() => compareHistoryContent(from, from)).toThrow('unsupported-content');
  } finally { documents.forEach((doc) => doc.destroy()); }
});
