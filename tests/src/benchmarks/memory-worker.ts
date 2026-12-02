import * as Y from 'yjs';
import { firstParagraphText, seedRichDocument } from '../crdt-structure';

type WorkloadMode = 'append' | 'mixed' | 'middle';

const [clientCountRaw, operationsRaw, initialCharsRaw, modeRaw = 'append'] = process.argv.slice(2);
const clientCount = Number(clientCountRaw);
const operations = Number(operationsRaw);
const initialChars = Number(initialCharsRaw);
const mode = modeRaw as WorkloadMode;

if (
  ![clientCount, operations, initialChars].every((value) => Number.isInteger(value) && value > 0) ||
  !['append', 'mixed', 'middle'].includes(mode)
) {
  throw new Error('Expected positive clientCount, operations, initialChars and mode (append|mixed|middle)');
}
if (!global.gc) throw new Error('Run memory worker with --expose-gc');

function applyDeterministicWorkload(doc: Y.Doc, client: number, count: number, workload: WorkloadMode): void {
  const text = firstParagraphText(doc);
  let state = (client + 1) * 1103515245 + 12345;
  const nextRand = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };

  for (let i = 0; i < count; i += 1) {
    const len = text.length;
    if (workload === 'append') {
      text.insert(len, `${client}-${i % 10}`);
      continue;
    }
    if (workload === 'middle') {
      text.insert(Math.floor(len / 2), String.fromCharCode(97 + ((client + i) % 26)));
      continue;
    }

    const r = nextRand();
    if (r < 0.65 || len < 4) {
      const pos = Math.floor(nextRand() * (len + 1));
      text.insert(pos, String.fromCharCode(97 + ((client + i) % 26)));
    } else if (r < 0.85) {
      const pos = Math.floor(nextRand() * Math.max(1, len - 2));
      const del = Math.min(2, len - pos);
      if (del > 0) text.delete(pos, del);
    } else {
      const pos = Math.floor(nextRand() * Math.max(1, len - 3));
      const span = Math.min(4, len - pos);
      if (span > 0) text.format(pos, span, i % 2 === 0 ? { bold: true } : { italic: true });
    }
  }
}

global.gc();
const docs: Y.Doc[] = [];
for (let client = 0; client < clientCount; client += 1) {
  const doc = new Y.Doc();
  seedRichDocument(doc, [{ text: 'x'.repeat(initialChars) }]);
  applyDeterministicWorkload(doc, client, operations, mode);
  docs.push(doc);
}

const encodeStart = performance.now();
const encodedStates = docs.map((doc) => Y.encodeStateAsUpdate(doc));
const encodeMs = performance.now() - encodeStart;

const parseStart = performance.now();
const parsedDocs = encodedStates.map((encoded) => {
  const copy = new Y.Doc();
  Y.applyUpdate(copy, encoded);
  return copy;
});
const parseMs = performance.now() - parseStart;
parsedDocs.forEach((doc) => doc.destroy());

global.gc();
const memory = process.memoryUsage();
console.log(JSON.stringify({
  client_count: clientCount,
  operations_per_client: operations,
  initial_chars: initialChars,
  final_document_bytes: encodedStates.reduce((bytes, encoded) => bytes + encoded.byteLength, 0),
  encode_ms: encodeMs,
  parse_ms: parseMs,
  heap_used_retained_bytes: memory.heapUsed,
  rss_retained_bytes: memory.rss,
}));
docs.forEach((doc) => doc.destroy());
