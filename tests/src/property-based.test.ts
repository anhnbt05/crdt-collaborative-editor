/**
 * Property-Based Tests — Dùng fast-check để sinh thao tác ngẫu nhiên
 *
 * Kiểm tra rằng bất kể chuỗi thao tác nào,
 * Yjs luôn đảm bảo convergence (hội tụ).
 */
import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import * as Y from 'yjs';

// Helper: sync hai docs offline
function syncDocs(doc1: Y.Doc, doc2: Y.Doc) {
  const sv1 = Y.encodeStateVector(doc1);
  const sv2 = Y.encodeStateVector(doc2);
  const diff1to2 = Y.encodeStateAsUpdate(doc1, sv2);
  const diff2to1 = Y.encodeStateAsUpdate(doc2, sv1);
  Y.applyUpdate(doc2, diff1to2);
  Y.applyUpdate(doc1, diff2to1);
}

// Arbitrary: operation on a Y.Text
type TextOp =
  | { type: 'insert'; pos: number; text: string }
  | { type: 'delete'; pos: number; len: number }
  | { type: 'format'; pos: number; len: number; attr: string; value: boolean };

function textOpArb(maxLen: number): fc.Arbitrary<TextOp> {
  return fc.oneof(
    fc.record({
      type: fc.constant('insert' as const),
      pos: fc.nat({ max: Math.max(0, maxLen) }),
      text: fc.string({ minLength: 1, maxLength: 5 }),
    }),
    fc.record({
      type: fc.constant('delete' as const),
      pos: fc.nat({ max: Math.max(0, maxLen - 1) }),
      len: fc.nat({ max: Math.max(1, Math.min(3, maxLen)) }),
    }),
    fc.record({
      type: fc.constant('format' as const),
      pos: fc.nat({ max: Math.max(0, maxLen - 1) }),
      len: fc.nat({ max: Math.max(1, Math.min(3, maxLen)) }),
      attr: fc.constantFrom('bold', 'italic'),
      value: fc.boolean(),
    }),
  );
}

function applyOp(text: Y.Text, op: TextOp) {
  const len = text.toString().length;
  if (op.type === 'insert') {
    const pos = Math.min(op.pos, len);
    text.insert(pos, op.text);
  } else if (op.type === 'delete') {
    if (len === 0) return;
    const pos = Math.min(op.pos, len - 1);
    const deleteLen = Math.min(op.len, len - pos);
    if (deleteLen > 0) text.delete(pos, deleteLen);
  } else if (op.type === 'format') {
    if (len === 0) return;
    const pos = Math.min(op.pos, len - 1);
    const fmtLen = Math.min(op.len, len - pos);
    if (fmtLen > 0) text.format(pos, fmtLen, { [op.attr]: op.value });
  }
}

describe('Property-Based Tests — Random Operations', () => {
  it('bất kỳ chuỗi thao tác nào trên 2 client offline → hội tụ sau sync', () => {
    fc.assert(
      fc.property(
        fc.array(textOpArb(20), { minLength: 1, maxLength: 10 }),
        fc.array(textOpArb(20), { minLength: 1, maxLength: 10 }),
        (ops1, ops2) => {
          // Tạo trạng thái ban đầu
          const origin = new Y.Doc();
          origin.getText('content').insert(0, 'INIT');

          const c1 = new Y.Doc();
          const c2 = new Y.Doc();
          Y.applyUpdate(c1, Y.encodeStateAsUpdate(origin));
          Y.applyUpdate(c2, Y.encodeStateAsUpdate(origin));

          // Áp dụng ops offline
          for (const op of ops1) applyOp(c1.getText('content'), op);
          for (const op of ops2) applyOp(c2.getText('content'), op);

          // Sync
          syncDocs(c1, c2);

          // Hội tụ
          expect(c1.getText('content').toString()).toBe(
            c2.getText('content').toString(),
          );
        },
      ),
      { numRuns: 200 },
    );
  });

  it('ba client offline → hội tụ sau pairwise sync', () => {
    fc.assert(
      fc.property(
        fc.array(textOpArb(15), { minLength: 1, maxLength: 5 }),
        fc.array(textOpArb(15), { minLength: 1, maxLength: 5 }),
        fc.array(textOpArb(15), { minLength: 1, maxLength: 5 }),
        (ops1, ops2, ops3) => {
          const origin = new Y.Doc();
          origin.getText('content').insert(0, 'START');

          const clients = [new Y.Doc(), new Y.Doc(), new Y.Doc()];
          for (const c of clients) {
            Y.applyUpdate(c, Y.encodeStateAsUpdate(origin));
          }

          const allOps = [ops1, ops2, ops3];
          for (let i = 0; i < 3; i++) {
            for (const op of allOps[i]) {
              applyOp(clients[i].getText('content'), op);
            }
          }

          // Pairwise sync
          syncDocs(clients[0], clients[1]);
          syncDocs(clients[1], clients[2]);
          syncDocs(clients[0], clients[2]);

          const results = clients.map((c) => c.getText('content').toString());
          expect(results[0]).toBe(results[1]);
          expect(results[1]).toBe(results[2]);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('duplicate updates are idempotent', () => {
    fc.assert(
      fc.property(
        fc.array(textOpArb(15), { minLength: 1, maxLength: 8 }),
        fc.integer({ min: 2, max: 5 }),
        (ops, duplicateCount) => {
          const doc = new Y.Doc();
          doc.getText('content').insert(0, 'BASE');

          for (const op of ops) applyOp(doc.getText('content'), op);

          const update = Y.encodeStateAsUpdate(doc);

          const target = new Y.Doc();
          for (let i = 0; i < duplicateCount; i++) {
            Y.applyUpdate(target, update);
          }

          expect(target.getText('content').toString()).toBe(
            doc.getText('content').toString(),
          );
        },
      ),
      { numRuns: 100 },
    );
  });
});

