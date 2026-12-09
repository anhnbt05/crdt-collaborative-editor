import type { BrowserContext, Page } from '@playwright/test';

/** Redirect only the app transport to a test-owned server; leave Vite HMR untouched. */
export async function useCollaborationServer(target: BrowserContext | Page, websocketUrl: string) {
  await target.addInitScript((port) => {
    const NativeWebSocket = window.WebSocket;
    window.WebSocket = class extends NativeWebSocket {
      constructor(url: string | URL, protocols?: string | string[]) {
        const address = new URL(url);
        if (address.pathname === '/collaboration') address.port = port;
        super(address, protocols);
      }
    };
  }, new URL(websocketUrl).port);
}
