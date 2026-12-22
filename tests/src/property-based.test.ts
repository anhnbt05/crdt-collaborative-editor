import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import * as Y from 'yjs';
import {
  firstParagraphText,
  normalizedRichDocument,
  richTextContent,
  seedRichDocument,
  synchronizeUntilEqual,
} from './crdt-structure';

type RichOp =
  | { type: 'insert'; pos: number; text: string }
  | { type: 'delete'; pos: number; len: number }
  | { type: 'format'; pos: number; len: number; attr: 'bold' | 'italic'; value: boolean };

const operationArbitrary: fc.Arbitrary<RichOp> = fc.oneof(
  fc.record({
    type: fc.constant('insert' as const),
    pos: fc.nat({ max: 40 }),
    text: fc.constantFrom('a', 'b', 'c', 'X', 'Y', 'Z', 'hello'),
  }),
  fc.record({ type: fc.constant('delete' as const), pos: fc.nat({ max: 40 }), len: fc.integer({ min: 1, max: 5 }) }),
  fc.record({
    type: fc.constant('format' as const),
    pos: fc.nat({ max: 40 }),
    len: fc.integer({ min: 1, max: 5 }),
    attr: fc.constantFrom('bold' as const, 'italic' as const),
    value: fc.boolean(),
  }),
);

function applyOperation(doc: Y.Doc, operation: RichOp): void {
  const text = firstParagraphText(doc);
  const length = text.toString().length;
  if (operation.type === 'insert') {
    text.insert(Math.min(operation.pos, length), operation.text);
    return;
  }
  if (length === 0) return;
  const pos = Math.min(operation.pos, length - 1);
  const span = Math.min(operation.len, length - pos);
  if (span === 0) return;
  if (operation.type === 'delete') text.delete(pos, span);
  else text.format(pos, span, { [operation.attr]: operation.value });
}

function cloneDoc(source: Y.Doc): Y.Doc {
  const clone = new Y.Doc();
  Y.applyUpdate(clone, Y.encodeStateAsUpdate(source));
  return clone;
}

function persistFailure(name: string, details: unknown): void {
  const path = resolve(process.cwd(), 'reports', 'property-failures.json');
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify({ name, ...details as object }, null, 2)}\n`, 'utf8');
}

async function runClientCountProperty(clientCount: number, numRuns: number, maxOperations: number, exactOperations = false): Promise<void> {
  const origin = new Y.Doc();
  seedRichDocument(origin, [{ text: 'START' }]);
  const perClientOperations = exactOperations ? Math.floor(maxOperations / clientCount) : 1;
  const property = fc.property(
    fc.array(fc.array(operationArbitrary, { minLength: perClientOperations, maxLength: exactOperations ? perClientOperations : maxOperations }), {
      minLength: clientCount,
      maxLength: clientCount,
    }),
    (operationSets) => {
      const clients = Array.from({ length: clientCount }, () => cloneDoc(origin));
      operationSets.forEach((operations, index) => operations.forEach((operation) => applyOperation(clients[index], operation)));
      expect(synchronizeUntilEqual(clients, 8)).toBe(true);
      const states = clients.map((client) => normalizedRichDocument(client));
      expect(new Set(states).size).toBe(1);
      expect(states[0]).toContain('"type":"doc"');
    },
  );

  const seed = process.env.CRDT_SEED ? Number(process.env.CRDT_SEED) : undefined;
  const path = process.env.CRDT_PATH;
  await fc.assert(property, {
    numRuns, seed, path,
    plugins: [() => ({
      onAllRunsComplete(result) {
        if (!result.failed) return;
        persistFailure(`rich-text-${clientCount}-clients`, {
          seed: result.seed,
          path: result.counterexamplePath,
          counterexample: result.counterexample,
          numRuns: result.numRuns,
          reproduction: `CRDT_SEED=${result.seed} CRDT_PATH=${result.counterexamplePath} pnpm test:unit -- -t "${clientCount} clients"`,
        });
      },
    })],
  });
}

describe('fast-check rich-text convergence across client counts', () => {
  it('2 clients converge with normalized content and mark spans', () => runClientCountProperty(2, 200, 12));
  it('3 clients converge with normalized content and mark spans', () => runClientCountProperty(3, 120, 10));
  it('5 clients converge with normalized content and mark spans', () => runClientCountProperty(5, 80, 8));

  it('keeps Y.Text as a differential baseline for text content', () => {
    const rich = new Y.Doc();
    seedRichDocument(rich, [{ text: 'BASE' }]);
    const baseline = new Y.Doc();
    baseline.getText('content').insert(0, 'BASE');
    expect(richTextContent(rich)).toBe(baseline.getText('content').toString());
  });
});

describe('fast-check dedicated large-scale runs', () => {
  const stressEnabled = process.env.CRDT_STRESS === '1';

  it.skipIf(!stressEnabled)('runs a reproducible 1,000-operation 5-client workload', () => {
    return runClientCountProperty(5, 1, 1000, true);
  });

  it.skipIf(!stressEnabled)('runs a reproducible 10,000-operation 5-client workload', () => {
    return runClientCountProperty(5, 1, 10000, true);
  });
});

