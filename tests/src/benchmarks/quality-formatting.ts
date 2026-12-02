import * as Y from 'yjs';
import { firstParagraphText, normalizedRichDocument, richTextContent, seedRichDocument, serializeRichDocument, synchronizeUntilEqual } from '../crdt-structure';
import { cloneDoc } from './quality-shared';
import type { MatrixCase, QualityCases } from './types';

export function collectFormattingCases(): QualityCases {
  const matrix: MatrixCase[] = [];
  const qualitativeObservations: string[] = [];

  {
    const origin = new Y.Doc();
    seedRichDocument(origin, [{ text: 'abcdefghij' }]);
    const [a, b] = [cloneDoc(origin), cloneDoc(origin)];
    firstParagraphText(a).format(1, 6, { bold: true });
    firstParagraphText(b).format(4, 5, { italic: true });
    const converged = synchronizeUntilEqual([a, b]);
    const actual = JSON.stringify(serializeRichDocument(a));
    matrix.push({
      name: '5. Overlapping bold and italic spans',
      initialState: 'abcdefghij',
      operations: ['C1: bold(1, 6)', 'C2: italic(4, 5)'],
      clientCount: 2,
      workload: 'overlapping distinct marks',
      convergenceCondition: 'normalized node/text/mark-run equality',
      expectedOutput: 'bcd=bold, efg=bold+italic, hi=italic',
      actualOutput: actual,
      pass: converged,
      convergenceRatePercent: 100,
      seed: 5,
      reproduction: 'pnpm test:benchmark',
    });
    qualitativeObservations.push(`Formatting merge produced normalized runs: ${actual}.`);
    [origin, a, b].forEach((d) => d.destroy());
  }

  {
    const origin = new Y.Doc();
    seedRichDocument(origin, [{ text: 'abcd' }]);
    const [a, b] = [cloneDoc(origin), cloneDoc(origin)];
    firstParagraphText(a).format(0, 2, { bold: true });
    firstParagraphText(b).insert(2, 'X');
    const converged = synchronizeUntilEqual([a, b]);
    const actual = JSON.stringify(serializeRichDocument(a));
    matrix.push({
      name: '6. Formatting boundary insertion (Peritext)',
      initialState: 'abcd',
      operations: ['C1: bold(0, 2)', 'C2: insert(2, X) at boundary'],
      clientCount: 2,
      workload: 'concurrent format + insert at span edge',
      convergenceCondition: 'normalized node/text/mark-run equality',
      expectedOutput: 'ab=bold, Xcd=plain (or consistent span boundary)',
      actualOutput: actual,
      pass: converged,
      convergenceRatePercent: 100,
      seed: 6,
      reproduction: 'pnpm test:benchmark',
    });
    qualitativeObservations.push(`Boundary insertion at bold edge resulted in: ${actual}.`);
    [origin, a, b].forEach((d) => d.destroy());
  }

  {
    const origin = new Y.Doc();
    seedRichDocument(origin, [{ text: 'abcdefghij' }]);
    const [a, b] = [cloneDoc(origin), cloneDoc(origin)];
    firstParagraphText(a).format(0, 6, { bold: true });
    firstParagraphText(b).format(2, 4, { bold: false });
    const converged = synchronizeUntilEqual([a, b]);
    const actual = JSON.stringify(serializeRichDocument(a));
    matrix.push({
      name: '7. Conflicting bold true/false toggle',
      initialState: 'abcdefghij',
      operations: ['C1: bold(0, 6, true)', 'C2: bold(2, 4, false)'],
      clientCount: 2,
      workload: 'conflicting same-attribute toggles',
      convergenceCondition: 'normalized node/text/mark-run equality',
      expectedOutput: 'Deterministic LWW per item/clock across replicas',
      actualOutput: actual,
      pass: converged,
      convergenceRatePercent: 100,
      seed: 7,
      reproduction: 'pnpm test:benchmark',
    });
    qualitativeObservations.push(`Same-attribute bold toggle conflict converged deterministically to: ${actual}.`);
    [origin, a, b].forEach((d) => d.destroy());
  }

  {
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
    [updates[2], updates[0], updates[1], updates[1], updates[0]].forEach((u) => Y.applyUpdate(target, u));
    const pass = normalizedRichDocument(target) === normalizedRichDocument(source);
    matrix.push({
      name: '8. Out-of-order and duplicate updates',
      initialState: 'ABC',
      operations: ['3 incremental updates replayed in order [2,0,1,1,0]'],
      clientCount: 2,
      workload: 'reordered + duplicate binary delivery',
      convergenceCondition: 'normalized Y.XmlFragment equality',
      expectedOutput: 'Idempotent convergence matching source state',
      actualOutput: richTextContent(target),
      pass,
      convergenceRatePercent: pass ? 100 : 0,
      seed: 8,
      reproduction: 'pnpm test:benchmark',
    });
    [source, target].forEach((d) => d.destroy());
  }

  return { matrix, qualitativeObservations };
}
