import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { DeliveryRecorder, percentile } from './benchmarks/scale-workload';
import { seedRichDocument } from './crdt-structure';

describe('scale benchmark measurements', () => {
  it('uses nearest-rank percentiles', () => {
    const samples = [9, 1, 5, 3, 8, 2, 10, 7, 4, 6];
    expect(percentile(samples, 0.5)).toBe(5);
    expect(percentile(samples, 0.95)).toBe(10);
    expect(percentile(samples, 0.99)).toBe(10);
  });

  it('counts each remote application once, including after a duplicate update', async () => {
    const source = new Y.Doc();
    seedRichDocument(source, [{ text: 'base' }]);
    const receivers = [new Y.Doc(), new Y.Doc()];
    receivers.forEach((doc) => Y.applyUpdate(doc, Y.encodeStateAsUpdate(source)));
    const baselineVector = Y.encodeStateVector(receivers[0]);
    const recorder = new DeliveryRecorder([source, ...receivers]);
    try {
      const startedAt = performance.now();
      recorder.start('op-1', 0, startedAt);
      source.transact(() => {
        const text = source.getXmlFragment('default').toArray()[0] as Y.XmlElement;
        const content = text.toArray()[0] as Y.XmlText;
        content.insert(content.length, ' edit');
        content.format(content.length - 5, 5, { bold: true });
        source.getMap<number>('benchmarkOperations').set('op-1', 0);
      });
      const update = Y.encodeStateAsUpdate(source, baselineVector);
      receivers.forEach((doc) => Y.applyUpdate(doc, update));
      await recorder.waitForAll(1000);

      expect(recorder.receiverLatencies).toHaveLength(2);
      expect(recorder.allPeersLatencies).toHaveLength(1);
      expect(recorder.completedInWindow(performance.now())).toBe(1);
      receivers.forEach((doc) => Y.applyUpdate(doc, update));
      expect(recorder.receiverLatencies).toHaveLength(2);
    } finally {
      recorder.close();
      source.destroy();
      receivers.forEach((doc) => doc.destroy());
    }
  });
});
