import * as Y from 'yjs';

export type MarkAttributes = Record<string, boolean | string | number>;

export interface RichTextRun {
  text: string;
  marks: MarkAttributes;
}

export interface RichTextNode {
  type: string;
  attrs: Record<string, unknown>;
  content: Array<RichTextNode | RichTextRun>;
}

export interface RichDocumentState {
  type: 'doc';
  content: RichTextNode[];
}

const sortedRecord = (value: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));

function serializeXmlChildren(xml: Y.XmlFragment | Y.XmlElement): Array<RichTextNode | RichTextRun> {
  const result: Array<RichTextNode | RichTextRun> = [];

  for (const child of xml.toArray()) {
    if (child instanceof Y.XmlText) {
      for (const delta of child.toDelta()) {
        const text = typeof delta.insert === 'string' ? delta.insert : String(delta.insert);
        const marks = (delta.attributes ?? {}) as MarkAttributes;
        if (text.length > 0) {
          const normalizedMarks = sortedRecord(marks) as MarkAttributes;
          const previous = result[result.length - 1];
          if (previous && 'marks' in previous && JSON.stringify(previous.marks) === JSON.stringify(normalizedMarks)) {
            previous.text += text;
          } else {
            result.push({ text, marks: normalizedMarks });
          }
        }
      }
      continue;
    }

    if (child instanceof Y.XmlElement) {
      result.push({
        type: child.nodeName,
        attrs: sortedRecord(child.getAttributes() as Record<string, unknown>),
        content: serializeXmlChildren(child),
      });
    }
  }

  return result;
}

/**
 * Canonical structural representation of the Tiptap/Y.XmlFragment model.
 * It compares node types, attributes, text, and normalized mark runs.
 */
export function serializeRichDocument(doc: Y.Doc, fieldName = 'default'): RichDocumentState {
  return {
    type: 'doc',
    content: serializeXmlChildren(doc.getXmlFragment(fieldName)).filter(
      (node): node is RichTextNode => 'type' in node,
    ),
  };
}

export function normalizedRichDocument(doc: Y.Doc, fieldName = 'default'): string {
  return JSON.stringify(serializeRichDocument(doc, fieldName));
}

export function richTextContent(doc: Y.Doc, fieldName = 'default'): string {
  return serializeXmlChildren(doc.getXmlFragment(fieldName))
    .flatMap((node) => ('text' in node ? [node.text] : collectText(node)))
    .join('');
}

function collectText(node: RichTextNode): string[] {
  return node.content.flatMap((child) => ('text' in child ? [child.text] : collectText(child)));
}

export function createParagraph(
  text: string,
  marks: MarkAttributes = {},
  attrs: Record<string, string> = {},
): Y.XmlElement {
  const paragraph = new Y.XmlElement('paragraph');
  Object.entries(attrs).forEach(([key, value]) => paragraph.setAttribute(key, value));
  const xmlText = new Y.XmlText();
  xmlText.insert(0, text);
  if (text.length > 0 && Object.keys(marks).length > 0) xmlText.format(0, text.length, marks);
  paragraph.insert(0, [xmlText]);
  return paragraph;
}

export function seedRichDocument(
  doc: Y.Doc,
  paragraphs: Array<{ text: string; marks?: MarkAttributes; attrs?: Record<string, string> }>,
  fieldName = 'default',
): Y.XmlFragment {
  const fragment = doc.getXmlFragment(fieldName);
  fragment.insert(
    0,
    paragraphs.map(({ text, marks, attrs }) => createParagraph(text, marks, attrs)),
  );
  return fragment;
}

export function firstParagraph(doc: Y.Doc, fieldName = 'default'): Y.XmlElement {
  const paragraph = doc.getXmlFragment(fieldName).toArray()[0];
  if (!(paragraph instanceof Y.XmlElement)) throw new Error('Expected a paragraph node');
  return paragraph;
}

export function firstParagraphText(doc: Y.Doc, fieldName = 'default'): Y.XmlText {
  const text = firstParagraph(doc, fieldName).toArray().find((child) => child instanceof Y.XmlText);
  if (!(text instanceof Y.XmlText)) throw new Error('Expected a paragraph text node');
  return text;
}

export function syncDocs(...docs: Y.Doc[]): void {
  const updates = docs.map((doc, index) => ({
    target: doc,
    update: Y.encodeStateAsUpdate(
      docs[(index + 1) % docs.length],
      Y.encodeStateVector(doc),
    ),
  }));
  updates.forEach(({ target, update }) => Y.applyUpdate(target, update));
}

export function synchronizeUntilEqual(docs: Y.Doc[], maxRounds = 5): boolean {
  for (let round = 0; round < maxRounds; round += 1) {
    syncDocs(...docs);
    const states = docs.map((doc) => normalizedRichDocument(doc));
    if (states.every((state) => state === states[0])) return true;
  }
  return false;
}


