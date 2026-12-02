import * as Y from 'yjs';
import { firstParagraphText, seedRichDocument } from '../crdt-structure';

const [clientCount, operations, initialChars] = process.argv.slice(2).map(Number);
if (![clientCount, operations, initialChars].every((value) => Number.isInteger(value) && value > 0)) {
  throw new Error('Expected positive client count, operation count, and initial character count');
}
if (!global.gc) throw new Error('Run memory worker with --expose-gc');

global.gc();
const docs: Y.Doc[] = [];
for (let client = 0; client < clientCount; client += 1) {
  const doc = new Y.Doc();
  seedRichDocument(doc, [{ text: 'x'.repeat(initialChars) }]);
  const text = firstParagraphText(doc);
  for (let i = 0; i < operations; i += 1) text.insert(text.length, `${client}-${i % 10}`);
  docs.push(doc);
}
global.gc();
const memory = process.memoryUsage();
console.log(JSON.stringify({
  client_count: clientCount,
  operations_per_client: operations,
  initial_chars: initialChars,
  final_document_bytes: docs.reduce((bytes, doc) => bytes + Y.encodeStateAsUpdate(doc).byteLength, 0),
  heap_used_retained_bytes: memory.heapUsed,
  rss_retained_bytes: memory.rss,
}));
docs.forEach((doc) => doc.destroy());
