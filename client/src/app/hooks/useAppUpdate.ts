import { useEffect, useRef, useState } from 'react';

function activateWorker(worker: ServiceWorker): Promise<void> {
  return new Promise((resolve, reject) => {
    const finish = (error?: Error) => {
      clearTimeout(timeout);
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      if (error) reject(error);
      else resolve();
    };
    const onControllerChange = () => finish();
    const timeout = setTimeout(() => finish(new Error('Chưa áp dụng được bản mới. Hãy thử lại.')), 8000);
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
    try {
      worker.postMessage({ type: 'SKIP_WAITING' });
    } catch {
      finish(new Error('Bản cập nhật không còn sẵn sàng. Hãy thử lại.'));
    }
  });
}

export function useAppUpdate(beforeReload: () => Promise<void>) {
  const [available, setAvailable] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const registration = useRef<ServiceWorkerRegistration>();
  const activated = useRef(false);
  const applying = useRef(false);

  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
    let disposed = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    let currentRegistration: ServiceWorkerRegistration | undefined;
    let installing: ServiceWorker | null = null;
    const notify = () => {
      if (disposed) return;
      setAvailable(true);
      setDismissed(false);
    };
    const check = () => {
      if (navigator.onLine) void registration.current?.update().catch(() => {});
    };
    let controller = navigator.serviceWorker?.controller;
    const onControllerChange = () => {
      const previous = controller;
      controller = navigator.serviceWorker.controller;
      if (previous && controller !== previous) {
        activated.current = true;
        notify();
      }
    };
    const onInstalled = () => {
      if (installing?.state === 'installed' && navigator.serviceWorker.controller) notify();
    };
    const onUpdateFound = () => {
      installing?.removeEventListener('statechange', onInstalled);
      installing = currentRegistration?.installing ?? null;
      installing?.addEventListener('statechange', onInstalled);
      onInstalled();
    };
    // Native registration gives each tab control of its own reload without an extra dependency.
    void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, {
      scope: import.meta.env.BASE_URL,
      updateViaCache: 'none',
    }).then((value) => {
      if (disposed) return;
      currentRegistration = value;
      registration.current = value;
      if (value.waiting) notify();
      value.addEventListener('updatefound', onUpdateFound);
      onUpdateFound();
      timer = setInterval(check, 60000);
    }).catch(() => {
      if (!disposed) setError('Chưa kiểm tra được bản cập nhật. Hãy tải lại khi có kết nối.');
    });
    window.addEventListener('focus', check);
    window.addEventListener('online', check);
    navigator.serviceWorker?.addEventListener('controllerchange', onControllerChange);
    return () => {
      disposed = true;
      clearInterval(timer);
      window.removeEventListener('focus', check);
      window.removeEventListener('online', check);
      navigator.serviceWorker?.removeEventListener('controllerchange', onControllerChange);
      currentRegistration?.removeEventListener('updatefound', onUpdateFound);
      installing?.removeEventListener('statechange', onInstalled);
    };
  }, []);

  const update = async () => {
    if (applying.current) return;
    applying.current = true;
    setUpdating(true);
    setError(null);
    try {
      await beforeReload();
      const waiting = registration.current?.waiting;
      if (waiting) await activateWorker(waiting);
      else if (!activated.current) throw new Error('Bản cập nhật chưa sẵn sàng. Hãy thử lại khi có kết nối.');
      // Editing can continue while the new worker activates, so save again just before reload.
      await beforeReload();
      window.location.reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể cập nhật. Bản hiện tại vẫn được giữ.');
      setUpdating(false);
      applying.current = false;
    }
  };

  return { available, dismissed, setDismissed, updating, error, update };
}
