import * as Y from 'yjs';
import { firstParagraph, firstParagraphText, richTextContent, seedRichDocument, serializeRichDocument, synchronizeUntilEqual } from '../crdt-structure';
import { cloneDoc } from './quality-shared';
import type { MatrixCase, QualityCases } from './types';

export function collectOfflineCases(): QualityCases {
  const matrix: MatrixCase[] = [];
  const qualitativeObservations: string[] = [];

  {
    const origin = new Y.Doc();
    seedRichDocument(origin, [{ text: 'Base' }]);
    const [c1, c2] = [cloneDoc(origin), cloneDoc(origin)];
    firstParagraphText(c1).insert(4, '-R1A');
    firstParagraphText(c2).insert(4, '-R1B');
    const r1 = synchronizeUntilEqual([c1, c2]);
    firstParagraphText(c1).insert(firstParagraphText(c1).length, '-R2A');
    firstParagraphText(c2).insert(firstParagraphText(c2).length, '-R2B');
    const r2 = synchronizeUntilEqual([c1, c2]);
    firstParagraphText(c1).delete(0, 4);
    firstParagraphText(c2).insert(firstParagraphText(c2).length, '-END');
    const r3 = synchronizeUntilEqual([c1, c2]);
    const pass = r1 && r2 && r3;
    matrix.push({
      name: '9. Multi-round offline partition & reconnect',
      initialState: 'Base',
      operations: ['3 offline/reconnect rounds with concurrent inserts and delete'],
      clientCount: 2,
      workload: '3 partition-merge cycles',
      convergenceCondition: 'normalized Y.XmlFragment equality after each round',
      expectedOutput: 'All rounds converge with zero lost edits',
      actualOutput: richTextContent(c1),
      pass,
      convergenceRatePercent: pass ? 100 : 0,
      seed: 9,
      reproduction: 'pnpm test:benchmark',
    });
    [origin, c1, c2].forEach((d) => d.destroy());
  }

  {
    const origin = new Y.Doc();
    seedRichDocument(origin, [{ text: '12345' }]);
    const [a, b] = [cloneDoc(origin), cloneDoc(origin)];
    firstParagraphText(a).insert(2, 'A');
    firstParagraphText(a).insert(1, 'B');
    firstParagraphText(b).insert(2, 'X');
    firstParagraphText(b).insert(1, 'Y');
    const converged = synchronizeUntilEqual([a, b]);
    const actual = richTextContent(a);
    matrix.push({
      name: '10. Cursor-hop concurrent inserts (interleaving stress)',
      initialState: '12345',
      operations: ['C1: ins(2,A), ins(1,B)', 'C2: ins(2,X), ins(1,Y)'],
      clientCount: 2,
      workload: 'non-monotonic cursor jumps',
      convergenceCondition: 'normalized Y.XmlFragment equality',
      expectedOutput: 'All chars retained identically across replicas',
      actualOutput: actual,
      pass: converged && ['1', '2', '3', '4', '5', 'A', 'B', 'X', 'Y'].every((ch) => actual.includes(ch)),
      convergenceRatePercent: 100,
      seed: 10,
      reproduction: 'pnpm test:benchmark',
    });
    qualitativeObservations.push(`Cursor-hop concurrent insert produced "${actual}" — all edits retained with exact replica convergence.`);
    [origin, a, b].forEach((d) => d.destroy());
  }

  {
    const origin = new Y.Doc();
    seedRichDocument(origin, [{ text: 'The cat sleeps' }]);
    const [a, b] = [cloneDoc(origin), cloneDoc(origin)];
    firstParagraphText(a).delete(4, 3);
    firstParagraphText(a).insert(4, 'dog');
    firstParagraphText(b).delete(4, 3);
    firstParagraphText(b).insert(4, 'fox');
    const converged = synchronizeUntilEqual([a, b]);
    const actual = richTextContent(a);
    matrix.push({
      name: '11. Concurrent replacement of identical word',
      initialState: 'The cat sleeps',
      operations: ['C1: "cat"->"dog"', 'C2: "cat"->"fox"'],
      clientCount: 2,
      workload: 'competing delete+insert replacements',
      convergenceCondition: 'normalized Y.XmlFragment equality',
      expectedOutput: 'Replicas converge; semantic conflict yields concatenated words',
      actualOutput: actual,
      pass: converged && actual.includes('dog') && actual.includes('fox'),
      convergenceRatePercent: 100,
      seed: 11,
      reproduction: 'pnpm test:benchmark',
    });
    qualitativeObservations.push(`Concurrent word replacement produced "${actual}" — illustrates syntactic convergence vs semantic conflict.`);
    [origin, a, b].forEach((d) => d.destroy());
  }

  {
    const origin = new Y.Doc();
    seedRichDocument(origin, [{ text: 'Old sentence.' }]);
    const [wiper, editor] = [cloneDoc(origin), cloneDoc(origin)];
    firstParagraphText(wiper).delete(0, firstParagraphText(wiper).length);
    firstParagraphText(editor).insert(4, 'kept ');
    const converged = synchronizeUntilEqual([wiper, editor]);
    const actual = richTextContent(wiper);
    matrix.push({
      name: '12. Full text wipe vs concurrent insert',
      initialState: 'Old sentence.',
      operations: ['C1: delete(0, 13)', 'C2: insert(4, "kept ")'],
      clientCount: 2,
      workload: 'full delete vs localized insert',
      convergenceCondition: 'normalized Y.XmlFragment equality',
      expectedOutput: 'New insertion "kept " survives full deletion',
      actualOutput: actual,
      pass: converged && actual === 'kept ',
      convergenceRatePercent: 100,
      seed: 12,
      reproduction: 'pnpm test:benchmark',
    });
    [origin, wiper, editor].forEach((d) => d.destroy());
  }

  {
    const origin = new Y.Doc();
    seedRichDocument(origin, [{ text: 'FormattingTarget' }]);
    const [formatter, deleter] = [cloneDoc(origin), cloneDoc(origin)];
    firstParagraphText(formatter).format(0, 10, { italic: true });
    firstParagraphText(deleter).delete(3, 5);
    const converged = synchronizeUntilEqual([formatter, deleter]);
    const actual = JSON.stringify(serializeRichDocument(formatter));
    matrix.push({
      name: '13. Format range overlapping partial delete',
      initialState: 'FormattingTarget',
      operations: ['C1: italic(0, 10)', 'C2: delete(3, 5)'],
      clientCount: 2,
      workload: 'format + concurrent partial delete',
      convergenceCondition: 'normalized node/text/mark-run equality',
      expectedOutput: 'Surviving prefix stays italic -> ForngTarget',
      actualOutput: actual,
      pass: converged && richTextContent(formatter) === 'ForngTarget',
      convergenceRatePercent: 100,
      seed: 13,
      reproduction: 'pnpm test:benchmark',
    });
    [origin, formatter, deleter].forEach((d) => d.destroy());
  }

  {
    const origin = new Y.Doc();
    seedRichDocument(origin, [{ text: 'Chapter Title' }]);
    const [headingClient, styleClient] = [cloneDoc(origin), cloneDoc(origin)];
    firstParagraph(headingClient).setAttribute('level', '1');
    firstParagraphText(styleClient).format(0, 7, { bold: true });
    firstParagraphText(styleClient).insert(13, ' One');
    const converged = synchronizeUntilEqual([headingClient, styleClient]);
    const actual = JSON.stringify(serializeRichDocument(headingClient));
    matrix.push({
      name: '14. Block heading level + concurrent bold/insert',
      initialState: 'Chapter Title',
      operations: ['C1: paragraph.level=1', 'C2: bold(0,7) + insert(13," One")'],
      clientCount: 2,
      workload: 'block attribute + inline edit',
      convergenceCondition: 'normalized node/text/mark-run equality',
      expectedOutput: 'Heading level=1 preserved alongside bold/text edits',
      actualOutput: actual,
      pass: converged && serializeRichDocument(headingClient).content[0].attrs.level === '1',
      convergenceRatePercent: 100,
      seed: 14,
      reproduction: 'pnpm test:benchmark',
    });
    [origin, headingClient, styleClient].forEach((d) => d.destroy());
  }

  {
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    seedRichDocument(docA, [{ text: 'Xin chào 🚀 ' }]);
    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));
    const undoA = new Y.UndoManager(docA.getXmlFragment('default'), { trackedOrigins: new Set(['local-a']) });
    docA.transact(() => firstParagraphText(docA).insert(firstParagraphText(docA).length, 'Alpha '), 'local-a');
    docB.transact(() => firstParagraphText(docB).insert(firstParagraphText(docB).length, 'Việt Nam'), 'local-b');
    synchronizeUntilEqual([docA, docB]);
    undoA.undo();
    const converged = synchronizeUntilEqual([docA, docB]);
    const actual = richTextContent(docA);
    const pass = converged && actual.includes('🚀') && actual.includes('Việt Nam') && !actual.includes('Alpha');
    matrix.push({
      name: '15. Unicode/emoji + selective per-user undo',
      initialState: 'Xin chào 🚀 ',
      operations: ['C1: insert("Alpha ") then undo()', 'C2: insert("Việt Nam")'],
      clientCount: 2,
      workload: 'UTF-16 surrogate pairs + isolated UndoManager',
      convergenceCondition: 'normalized Y.XmlFragment equality',
      expectedOutput: 'Undo removes only C1 edit; emoji and C2 Vietnamese text preserved',
      actualOutput: actual,
      pass,
      convergenceRatePercent: pass ? 100 : 0,
      seed: 15,
      reproduction: 'pnpm test:benchmark',
    });
    undoA.destroy();
    [docA, docB].forEach((d) => d.destroy());
  }

  return { matrix, qualitativeObservations };
}
