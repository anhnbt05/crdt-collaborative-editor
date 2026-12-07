import { useEffect, useState } from 'react';
import * as Y from 'yjs';
import type { IndexeddbPersistence } from 'y-indexeddb';

export type LocalSaveStatus = 'saving' | 'saved' | 'error';

export function useLocalSaveStatus(document: Y.Doc | null, persistence?: IndexeddbPersistence): LocalSaveStatus {
  const [status, setStatus] = useState<LocalSaveStatus>('saving');

  useEffect(() => {
    if (!document || !persistence) return;
    let disposed = false;
    let saving = false;
    let revision = 0;
    let savedStateVector: Uint8Array | undefined;
    let timer: ReturnType<typeof setTimeout>;
    const save = async () => {
      if (saving || disposed) return;
      saving = true;
      const currentRevision = revision;
      let timeout: ReturnType<typeof setTimeout> | undefined;
      try {
        await persistence.whenSynced;
        if (disposed) return;
        const database = persistence.db;
        if (!database || document.isDestroyed) throw new Error('Local draft unavailable');
        const nextStateVector = Y.encodeStateVector(document);
        await new Promise<void>((resolve, reject) => {
          // shortcut: uses y-indexeddb's updates store; recheck its schema when upgrading the library.
          const transaction = database.transaction('updates', 'readwrite');
          transaction.oncomplete = () => resolve();
          transaction.onabort = transaction.onerror = () => reject(new Error('Local save failed'));
          timeout = setTimeout(() => reject(new Error('Local save timed out')), 8000);
          transaction.objectStore('updates').add(Y.encodeStateAsUpdate(document, savedStateVector));
        });
        savedStateVector = nextStateVector;
        if (!disposed && currentRevision === revision) setStatus('saved');
      } catch {
        if (!disposed && currentRevision === revision) setStatus('error');
      } finally {
        clearTimeout(timeout);
        saving = false;
        if (!disposed && currentRevision !== revision) timer = setTimeout(() => void save(), 250);
      }
    };
    const schedule = () => {
      revision += 1;
      setStatus('saving');
      clearTimeout(timer);
      timer = setTimeout(() => void save(), 250);
    };
    document.on('update', schedule);
    schedule();
    return () => {
      disposed = true;
      clearTimeout(timer);
      document.off('update', schedule);
    };
  }, [document, persistence]);

  return status;
}
