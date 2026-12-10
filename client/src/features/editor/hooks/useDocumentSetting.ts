import { useCallback, useSyncExternalStore } from 'react';
import type * as Y from 'yjs';

const SETTINGS_MAP = 'documentSettings';
const serverSnapshot = () => undefined;

/** Subscribe only to the shared setting this component actually consumes. */
export function useDocumentSetting(document: Y.Doc | null, key: string) {
  const subscribe = useCallback((onChange: () => void) => {
    if (!document) return () => {};
    const settings = document.getMap<unknown>(SETTINGS_MAP);
    const observer = (event: Y.YMapEvent<unknown>) => {
      if (event.keysChanged.has(key)) onChange();
    };
    settings.observe(observer);
    return () => settings.unobserve(observer);
  }, [document, key]);
  const snapshot = useCallback(() => document?.getMap<unknown>(SETTINGS_MAP).get(key), [document, key]);
  const value = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  const setValue = useCallback((next: string | undefined) => {
    if (!document) return;
    const settings = document.getMap<unknown>(SETTINGS_MAP);
    if (next === undefined) {
      if (settings.has(key)) settings.delete(key);
    } else if (settings.get(key) !== next) settings.set(key, next);
  }, [document, key]);
  return [value, setValue] as const;
}
