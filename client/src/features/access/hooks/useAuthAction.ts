import { useSyncExternalStore } from 'react';

const event = 'syncwrite-auth-action-changed';
function subscribe(changed: () => void) {
  window.addEventListener('hashchange', changed);
  window.addEventListener(event, changed);
  return () => {
    window.removeEventListener('hashchange', changed);
    window.removeEventListener(event, changed);
  };
}
function snapshot() {
  const params = new URLSearchParams(window.location.hash.slice(1));
  return params.has('verify') ? window.location.hash : '';
}
export const useAuthAction = () => useSyncExternalStore(subscribe, snapshot);
