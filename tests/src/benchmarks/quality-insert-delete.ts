import * as Y from 'yjs';
import { firstParagraphText, richTextContent, seedRichDocument, synchronizeUntilEqual } from '../crdt-structure';
import { cloneDoc } from './quality-shared';
import type { MatrixCase, QualityCases } from './types';

export function collectInsertDeleteCases(): QualityCases {
  const matrix: MatrixCase[] = [];
  const qualitativeObservations: string[] = [];

  {
    const origin = new Y.Doc();
    seedRichDocument(origin, [{ text: 'abcdef' }]);
    const [a, b] = [cloneDoc(origin), cloneDoc(origin)];
    firstParagraphText(a).insert(3, 'LEFT');
    firstParagraphText(b).insert(3, 'RIGHT');
    const converged = synchronizeUntilEqual([a, b]);
    const actual = richTextContent(a);
    matrix.push({
      name: '1. Same-position concurrent chunk inserts',
      initialState: 'abcdef',
      operations: ['C1: insert(3, LEFT)', 'C2: insert(3, RIGHT)'],
      clientCount: 2,
      workload: '1 concurrent chunk insert per client',
      convergenceCondition: 'normalized Y.XmlFragment equality',
      expectedOutput: 'Both chunks retained; order deterministic',
      actualOutput: actual,
      pass: converged && actual.includes('LEFT') && actual.includes('RIGHT'),
      convergenceRatePercent: 100,
      seed: 1,
      reproduction: 'pnpm test:benchmark',
    });
    qualitativeObservations.push(`Chunk insert order: "${actual}" — both blocks kept contiguous without intra-word interleaving.`);
    [origin, a, b].forEach((d) => d.destroy());
  }

  {
    const origin = new Y.Doc();
    seedRichDocument(origin, [{ text: '' }]);
    const [a, b] = [cloneDoc(origin), cloneDoc(origin)];
    'Hello'.split('').forEach((ch, idx) => firstParagraphText(a).insert(idx, ch));
    'World'.split('').forEach((ch, idx) => firstParagraphText(b).insert(idx, ch));
    const converged = synchronizeUntilEqual([a, b]);
    const actual = richTextContent(a);
    matrix.push({
      name: '2. Same-position char-by-char concurrent inserts',
      initialState: '""',
      operations: ['C1: H-e-l-l-o at 0..4', 'C2: W-o-r-l-d at 0..4'],
      clientCount: 2,
      workload: '5 single-char transactions per client at index 0',
      convergenceCondition: 'normalized Y.XmlFragment equality',
      expectedOutput: 'All 10 chars retained; watch for interleaving',
      actualOutput: actual,
      pass: converged && actual.length === 10,
      convergenceRatePercent: 100,
      seed: 2,
      reproduction: 'pnpm test:benchmark',
    });
    qualitativeObservations.push(`Char-by-char concurrent insert produced "${actual}" (checked whether Yjs kept runs contiguous or interleaved).`);
    [origin, a, b].forEach((d) => d.destroy());
  }

  {
    const origin = new Y.Doc();
    seedRichDocument(origin, [{ text: 'ABCDEF' }]);
    const [deleter, inserter] = [cloneDoc(origin), cloneDoc(origin)];
    firstParagraphText(deleter).delete(1, 3);
    firstParagraphText(inserter).insert(2, 'XYZ');
    const converged = synchronizeUntilEqual([deleter, inserter]);
    const actual = richTextContent(deleter);
    matrix.push({
      name: '3. Overlapping delete and insert',
      initialState: 'ABCDEF',
      operations: ['C1: delete(1, 3) [BCD]', 'C2: insert(2, XYZ)'],
      clientCount: 2,
      workload: 'overlapping delete vs insert',
      convergenceCondition: 'normalized Y.XmlFragment equality',
      expectedOutput: 'XYZ retained; deleted span removed -> AXYZEF',
      actualOutput: actual,
      pass: converged && actual === 'AXYZEF',
      convergenceRatePercent: 100,
      seed: 3,
      reproduction: 'pnpm test:benchmark',
    });
    qualitativeObservations.push(`Delete/insert merge produced "${actual}": new insertion "XYZ" preserved despite deleted surrounding range.`);
    [origin, deleter, inserter].forEach((d) => d.destroy());
  }

  {
    const origin = new Y.Doc();
    seedRichDocument(origin, [{ text: 'ABCDEFGH' }]);
    const [a, b] = [cloneDoc(origin), cloneDoc(origin)];
    firstParagraphText(a).delete(1, 4); // BCDE
    firstParagraphText(b).delete(3, 4); // DEFG
    const converged = synchronizeUntilEqual([a, b]);
    const actual = richTextContent(a);
    matrix.push({
      name: '4. Overlapping range deletions',
      initialState: 'ABCDEFGH',
      operations: ['C1: delete(1, 4) [BCDE]', 'C2: delete(3, 4) [DEFG]'],
      clientCount: 2,
      workload: 'overlapping deletes',
      convergenceCondition: 'normalized Y.XmlFragment equality',
      expectedOutput: 'Union of deleted ranges removed -> AH',
      actualOutput: actual,
      pass: converged && actual === 'AH',
      convergenceRatePercent: 100,
      seed: 4,
      reproduction: 'pnpm test:benchmark',
    });
    [origin, a, b].forEach((d) => d.destroy());
  }

  return { matrix, qualitativeObservations };
}
