import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { useSessionParams } from '../src/app/hooks/useSessionParams';

export function mountNavigationHarness() {
  let session: ReturnType<typeof useSessionParams>;
  let delayedTitle: (title: string) => void;
  function Harness() {
    session = useSessionParams();
    return null;
  }
  const root = createRoot(document.createElement('div'));
  flushSync(() => root.render(createElement(Harness)));
  return {
    read: () => ({ name: session.docName, title: session.docTitle }),
    open: (name: string) => flushSync(() => session.switchDoc(name)),
    deferTitle: () => { delayedTitle = session.setDocTitle; },
    deliverTitle: (title: string) => flushSync(() => delayedTitle(title)),
    dispose: () => root.unmount(),
  };
}
