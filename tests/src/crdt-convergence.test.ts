/**
 * CRDT Unit Tests — Yjs Document Convergence
 *
 * Kịch bản kiểm thử:
 * 1. Hai client chèn nội dung đồng thời tại cùng vị trí
 * 2. Hai client xóa/chèn đồng thời tại cùng vị trí
 * 3. Network partition — chỉnh sửa offline rồi merge
 * 4. Out-of-order & duplicate updates
 * 5. Bold/Italic formatting convergence
 */
import { describe, it, expect, beforeEach } from 'vitest';
import * as Y from 'yjs';

// Helper: tạo cặp Y.Doc kết nối trực tiếp (simulate sync)
function createSyncedDocs(count = 2): Y.Doc[] {
  const docs: Y.Doc[] = [];
  for (let i = 0; i < count; i++) {
    docs.push(new Y.Doc());
  }
  // Cross-sync all docs
  for (let i = 0; i < docs.length; i++) {
    for (let j = 0; j < docs.length; j++) {
      if (i !== j) {
        docs[i].on('update', (update: Uint8Array) => {
          Y.applyUpdate(docs[j], update);
        });
      }
    }
  }
  return docs;
}

// Helper: tạo docs KHÔNG kết nối (simulate offline)
function createDisconnectedDocs(count = 2): Y.Doc[] {
  const docs: Y.Doc[] = [];
  for (let i = 0; i < count; i++) {
    docs.push(new Y.Doc());
  }
  return docs;
}

// Helper: sync hai docs offline bằng state vector exchange
function syncDocs(doc1: Y.Doc, doc2: Y.Doc) {
  const sv1 = Y.encodeStateVector(doc1);
  const sv2 = Y.encodeStateVector(doc2);
  const diff1to2 = Y.encodeStateAsUpdate(doc1, sv2);
  const diff2to1 = Y.encodeStateAsUpdate(doc2, sv1);
  Y.applyUpdate(doc2, diff1to2);
  Y.applyUpdate(doc1, diff2to1);
}

// Helper: get XmlFragment text content
function getTextContent(doc: Y.Doc, fieldName = 'default'): string {
  const xmlFragment = doc.getXmlFragment(fieldName);
  return xmlFragment.toDOM().textContent || '';
}

// Helper: get YText content
function getYTextContent(doc: Y.Doc, fieldName = 'content'): string {
  return doc.getText(fieldName).toString();
}

describe('CRDT Convergence — Concurrent Insert', () => {
  it('hai client chèn text đồng thời tại cùng vị trí → hội tụ', () => {
    const [doc1, doc2] = createSyncedDocs(2);

    const text1 = doc1.getText('content');
    const text2 = doc2.getText('content');

    // Cả hai client chèn tại vị trí 0 đồng thời
    text1.insert(0, 'Hello');
    text2.insert(0, 'World');

    // Kiểm tra hội tụ — cả hai phải có cùng nội dung
    expect(text1.toString()).toBe(text2.toString());
    // Nội dung phải chứa cả "Hello" và "World"
    const result = text1.toString();
    expect(result).toContain('Hello');
    expect(result).toContain('World');
  });

  it('ba client chèn text đồng thời → hội tụ', () => {
    const docs = createSyncedDocs(3);
    const texts = docs.map((d) => d.getText('content'));

    texts[0].insert(0, 'AAA');
    texts[1].insert(0, 'BBB');
    texts[2].insert(0, 'CCC');

    const results = texts.map((t) => t.toString());
    expect(results[0]).toBe(results[1]);
    expect(results[1]).toBe(results[2]);
    expect(results[0].length).toBe(9);
  });
});

describe('CRDT Convergence — Concurrent Delete + Insert', () => {
  it('một client xóa, một client chèn tại cùng vị trí → hội tụ', () => {
    const [doc1, doc2] = createSyncedDocs(2);
    const text1 = doc1.getText('content');
    const text2 = doc2.getText('content');

    // Khởi tạo nội dung ban đầu
    text1.insert(0, 'ABCDEF');
    expect(text2.toString()).toBe('ABCDEF');

    // Ngắt kết nối (simulate bằng cách tạo docs riêng rồi sync sau)
    const offDoc1 = new Y.Doc();
    const offDoc2 = new Y.Doc();

    // Copy state ban đầu
    Y.applyUpdate(offDoc1, Y.encodeStateAsUpdate(doc1));
    Y.applyUpdate(offDoc2, Y.encodeStateAsUpdate(doc1));

    const offText1 = offDoc1.getText('content');
    const offText2 = offDoc2.getText('content');

    // Client 1: xóa "BCD" (vị trí 1, length 3)
    offText1.delete(1, 3);
    // Client 2: chèn "XYZ" tại vị trí 2
    offText2.insert(2, 'XYZ');

    // Reconnect — sync
    syncDocs(offDoc1, offDoc2);

    // Hội tụ
    expect(offText1.toString()).toBe(offText2.toString());
    // "XYZ" phải được giữ lại (intent preservation)
    expect(offText1.toString()).toContain('XYZ');
  });

  it('hai client xóa overlapping ranges → hội tụ', () => {
    const offDoc1 = new Y.Doc();
    const offDoc2 = new Y.Doc();

    const sharedState = new Y.Doc();
    sharedState.getText('content').insert(0, 'ABCDEFGH');

    Y.applyUpdate(offDoc1, Y.encodeStateAsUpdate(sharedState));
    Y.applyUpdate(offDoc2, Y.encodeStateAsUpdate(sharedState));

    const t1 = offDoc1.getText('content');
    const t2 = offDoc2.getText('content');

    // Client 1 xóa vị trí 1-4 ("BCDE")
    t1.delete(1, 4);
    // Client 2 xóa vị trí 3-4 ("DEFG")
    t2.delete(3, 4);

    syncDocs(offDoc1, offDoc2);

    expect(t1.toString()).toBe(t2.toString());
    // Kết quả: xóa tất cả B,C,D,E,F,G → chỉ còn "AH"
    expect(t1.toString()).toBe('AH');
  });
});

describe('CRDT Convergence — Network Partition & Reconnect', () => {
  it('chỉnh sửa offline độc lập rồi reconnect → hội tụ', () => {
    // Tạo trạng thái ban đầu
    const origin = new Y.Doc();
    origin.getText('content').insert(0, 'Hello World');

    // Tạo 2 bản sao offline
    const client1 = new Y.Doc();
    const client2 = new Y.Doc();
    Y.applyUpdate(client1, Y.encodeStateAsUpdate(origin));
    Y.applyUpdate(client2, Y.encodeStateAsUpdate(origin));

    // Client 1 thêm text
    client1.getText('content').insert(5, ' Beautiful');
    // Client 2 thêm text khác
    client2.getText('content').insert(11, '!!! Yjs rocks');

    expect(client1.getText('content').toString()).toBe('Hello Beautiful World');
    expect(client2.getText('content').toString()).toBe('Hello World!!! Yjs rocks');

    // Reconnect
    syncDocs(client1, client2);

    // Hội tụ
    const result1 = client1.getText('content').toString();
    const result2 = client2.getText('content').toString();
    expect(result1).toBe(result2);
    expect(result1).toContain('Beautiful');
    expect(result1).toContain('Yjs rocks');
  });

  it('nhiều vòng offline/reconnect liên tiếp → luôn hội tụ', () => {
    const origin = new Y.Doc();
    origin.getText('content').insert(0, 'Base');

    const c1 = new Y.Doc();
    const c2 = new Y.Doc();
    Y.applyUpdate(c1, Y.encodeStateAsUpdate(origin));
    Y.applyUpdate(c2, Y.encodeStateAsUpdate(origin));

    // Vòng 1: offline edits
    c1.getText('content').insert(4, '-R1A');
    c2.getText('content').insert(4, '-R1B');
    syncDocs(c1, c2);
    expect(c1.getText('content').toString()).toBe(c2.getText('content').toString());

    // Vòng 2: thêm offline edits
    const len = c1.getText('content').toString().length;
    c1.getText('content').insert(len, '-R2A');
    c2.getText('content').insert(len, '-R2B');
    syncDocs(c1, c2);
    expect(c1.getText('content').toString()).toBe(c2.getText('content').toString());

    // Vòng 3
    const len2 = c1.getText('content').toString().length;
    c1.getText('content').delete(0, 4); // xóa "Base"
    c2.getText('content').insert(len2, '-END');
    syncDocs(c1, c2);
    expect(c1.getText('content').toString()).toBe(c2.getText('content').toString());
  });
});

describe('CRDT — Out-of-Order & Duplicate Updates', () => {
  it('xử lý updates đến sai thứ tự → hội tụ', () => {
    const doc1 = new Y.Doc();
    const text1 = doc1.getText('content');

    // Tạo nhiều updates
    const updates: Uint8Array[] = [];

    text1.insert(0, 'A');
    updates.push(Y.encodeStateAsUpdate(doc1));

    text1.insert(1, 'B');
    updates.push(Y.encodeStateAsUpdate(doc1));

    text1.insert(2, 'C');
    updates.push(Y.encodeStateAsUpdate(doc1));

    // Áp dụng updates sai thứ tự
    const doc2 = new Y.Doc();
    Y.applyUpdate(doc2, updates[2]); // C trước
    Y.applyUpdate(doc2, updates[0]); // A sau
    Y.applyUpdate(doc2, updates[1]); // B cuối

    expect(doc2.getText('content').toString()).toBe('ABC');
    expect(doc1.getText('content').toString()).toBe(doc2.getText('content').toString());
  });

  it('xử lý updates bị lặp lại (duplicate) → idempotent', () => {
    const doc1 = new Y.Doc();
    doc1.getText('content').insert(0, 'Hello');

    const update = Y.encodeStateAsUpdate(doc1);

    const doc2 = new Y.Doc();
    // Áp dụng cùng update 5 lần
    Y.applyUpdate(doc2, update);
    Y.applyUpdate(doc2, update);
    Y.applyUpdate(doc2, update);
    Y.applyUpdate(doc2, update);
    Y.applyUpdate(doc2, update);

    expect(doc2.getText('content').toString()).toBe('Hello');
  });

  it('differential sync đúng với state vector', () => {
    const doc1 = new Y.Doc();
    const doc2 = new Y.Doc();

    doc1.getText('content').insert(0, 'AAA');
    // Sync doc1 → doc2
    const sv2 = Y.encodeStateVector(doc2);
    const diff = Y.encodeStateAsUpdate(doc1, sv2);
    Y.applyUpdate(doc2, diff);

    expect(doc2.getText('content').toString()).toBe('AAA');

    // Thêm vào doc1
    doc1.getText('content').insert(3, 'BBB');

    // Diff sync lần nữa — chỉ gửi phần thiếu
    const sv2After = Y.encodeStateVector(doc2);
    const diff2 = Y.encodeStateAsUpdate(doc1, sv2After);

    // diff2 phải nhỏ hơn full state
    const fullState = Y.encodeStateAsUpdate(doc1);
    expect(diff2.byteLength).toBeLessThanOrEqual(fullState.byteLength);

    Y.applyUpdate(doc2, diff2);
    expect(doc2.getText('content').toString()).toBe('AAABBB');
  });
});

describe('CRDT — Rich Text Formatting (Bold/Italic)', () => {
  it('concurrent bold formatting → hội tụ', () => {
    const origin = new Y.Doc();
    const originText = origin.getText('content');
    originText.insert(0, 'Hello World');

    const c1 = new Y.Doc();
    const c2 = new Y.Doc();
    Y.applyUpdate(c1, Y.encodeStateAsUpdate(origin));
    Y.applyUpdate(c2, Y.encodeStateAsUpdate(origin));

    const t1 = c1.getText('content');
    const t2 = c2.getText('content');

    // Client 1: bold "Hello"
    t1.format(0, 5, { bold: true });
    // Client 2: italic "World"
    t2.format(6, 5, { italic: true });

    syncDocs(c1, c2);

    // Kiểm tra formatting
    const delta1 = t1.toDelta();
    const delta2 = t2.toDelta();

    expect(JSON.stringify(delta1)).toBe(JSON.stringify(delta2));

    // Phải có cả bold và italic
    const hasAttrs = delta1.some(
      (op: any) => op.attributes && op.attributes.bold
    );
    const hasItalic = delta1.some(
      (op: any) => op.attributes && op.attributes.italic
    );
    expect(hasAttrs).toBe(true);
    expect(hasItalic).toBe(true);
  });

  it('concurrent formatting cùng vùng → hội tụ (last-writer-wins per attribute)', () => {
    const origin = new Y.Doc();
    origin.getText('content').insert(0, 'ABCDEF');

    const c1 = new Y.Doc();
    const c2 = new Y.Doc();
    Y.applyUpdate(c1, Y.encodeStateAsUpdate(origin));
    Y.applyUpdate(c2, Y.encodeStateAsUpdate(origin));

    // Cả hai format cùng range
    c1.getText('content').format(0, 3, { bold: true });
    c2.getText('content').format(0, 3, { italic: true });

    syncDocs(c1, c2);

    const d1 = c1.getText('content').toDelta();
    const d2 = c2.getText('content').toDelta();

    expect(JSON.stringify(d1)).toBe(JSON.stringify(d2));
    // Phải có cả bold VÀ italic (merge)
    expect(d1[0].attributes?.bold).toBe(true);
    expect(d1[0].attributes?.italic).toBe(true);
  });
});

describe('CRDT — Data Integrity after Reload Simulation', () => {
  it('encode/decode state → phục hồi nội dung đầy đủ', () => {
    const doc = new Y.Doc();
    const text = doc.getText('content');
    text.insert(0, 'Persistent data');
    text.format(0, 10, { bold: true });

    // Simulate "save to IndexedDB"
    const encoded = Y.encodeStateAsUpdate(doc);

    // Simulate "reload page"
    const restored = new Y.Doc();
    Y.applyUpdate(restored, encoded);

    const restoredText = restored.getText('content');
    expect(restoredText.toString()).toBe('Persistent data');

    const delta = restoredText.toDelta();
    expect(delta[0].attributes?.bold).toBe(true);
  });

  it('incremental updates accumulate correctly', () => {
    const doc = new Y.Doc();
    const text = doc.getText('content');
    const allUpdates: Uint8Array[] = [];

    doc.on('update', (update: Uint8Array) => {
      allUpdates.push(update);
    });

    text.insert(0, 'A');
    text.insert(1, 'B');
    text.insert(2, 'C');
    text.delete(1, 1); // delete B
    text.insert(1, 'X');

    expect(text.toString()).toBe('AXC');

    // Replay all incremental updates on a new doc
    const replayed = new Y.Doc();
    for (const up of allUpdates) {
      Y.applyUpdate(replayed, up);
    }
    expect(replayed.getText('content').toString()).toBe('AXC');
  });
});

