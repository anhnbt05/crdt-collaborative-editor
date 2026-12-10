import * as Y from 'yjs';
import type { IndexeddbPersistence } from 'y-indexeddb';

export async function persistBeforeReload(document: Y.Doc, persistence: IndexeddbPersistence): Promise<void> {
  let revision = 0;
  const onUpdate = () => { revision += 1; };
  document.on('update', onUpdate);
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  try {
    await Promise.race([
      (async () => {
        await persistence.whenSynced;
        const database = persistence.db;
        if (stopped || !database || document.isDestroyed) throw new Error('Tài liệu chưa sẵn sàng để lưu.');
        for (let attempt = 0; attempt < 10; attempt += 1) {
          const savedRevision = revision;
          await new Promise<void>((resolve, reject) => {
            // shortcut: uses y-indexeddb's updates store; recheck its schema when upgrading the library.
            const transaction = database.transaction('updates', 'readwrite');
            transaction.oncomplete = () => resolve();
            transaction.onabort = transaction.onerror = () => reject(new Error('Không lưu được bản nháp trên thiết bị.'));
            transaction.objectStore('updates').add(Y.encodeStateAsUpdate(document));
          });
          if (stopped || document.isDestroyed) throw new Error('Tài liệu đã thay đổi trong lúc lưu.');
          if (savedRevision === revision) return;
        }
        throw new Error('Tài liệu đang thay đổi liên tục. Hãy thử cập nhật lại sau.');
      })(),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error('Chưa xác nhận được bản nháp đã lưu. Hãy thử lại.')), 8000);
      }),
    ]);
  } finally {
    stopped = true;
    clearTimeout(timeout);
    document.off('update', onUpdate);
  }
}
