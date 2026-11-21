import {
  Hocuspocus,
  onConnectPayload,
  onDisconnectPayload,
  onLoadDocumentPayload,
  onRequestPayload,
  onStoreDocumentPayload,
} from '@hocuspocus/server';
import { IncomingMessage } from 'http';
import * as Y from 'yjs';
import { recordHistorySnapshot, listHistory, getHistoryUpdate } from './history';

// Metrics tracking
const metrics = {
  totalConnections: 0,
  activeConnections: 0,
  totalMessages: 0,
  totalBytesIn: 0,
  totalBytesOut: 0,
  documentsLoaded: 0,
  documentsStored: 0,
  startTime: Date.now(),
};

const HISTORY_SNAPSHOT_INTERVAL_MS = 30000;

function readJsonBody(request: IncomingMessage): Promise<any> {
  return new Promise((resolve) => {
    let data = '';
    request.on('data', (chunk: Buffer) => { data += chunk.toString(); });
    request.on('end', () => {
      try { resolve(data ? JSON.parse(data) : {}); } catch { resolve({}); }
    });
  });
}

// Simple in-memory document store for persistence
const documentStore = new Map<string, Uint8Array>();

const server = new Hocuspocus({
  port: 1234,
  
  async onConnect(data: onConnectPayload) {
    metrics.totalConnections++;
    metrics.activeConnections++;
    console.log(`[${new Date().toISOString()}] Client connected. Active: ${metrics.activeConnections}, Total: ${metrics.totalConnections}`);
  },

  async onDisconnect(data: onDisconnectPayload) {
    metrics.activeConnections--;
    console.log(`[${new Date().toISOString()}] Client disconnected. Active: ${metrics.activeConnections}`);
  },

  async onLoadDocument(data: onLoadDocumentPayload): Promise<any> {
    metrics.documentsLoaded++;
    const docName = data.documentName;
    console.log(`[${new Date().toISOString()}] Loading document: ${docName}`);
    
    // Load from in-memory store if available
    const stored = documentStore.get(docName);
    if (stored) {
      const update = stored;
      Y.applyUpdate(data.document, update);
      console.log(`[${new Date().toISOString()}] Restored document: ${docName} (${update.byteLength} bytes)`);
    }
    
    return data.document;
  },

  async onStoreDocument(data: onStoreDocumentPayload) {
    metrics.documentsStored++;
    const docName = data.documentName;
    const state = Y.encodeStateAsUpdate(data.document);
    documentStore.set(docName, state);

    metrics.totalBytesOut += state.byteLength;
    console.log(`[${new Date().toISOString()}] Stored document: ${docName} (${state.byteLength} bytes)`);
  },

  async onRequest(data: onRequestPayload) {
    const { request, response, instance } = data;
    const url = new URL(request.url ?? '/', 'http://localhost');

    if (url.pathname === '/api/history' && request.method === 'GET') {
      const docName = url.searchParams.get('doc') || 'default-doc';
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(listHistory(docName)));
      // Falsy throw: Hocuspocus's default onRequest response runs after hooks;
      // the empty throw stops it (Server.requestHandler catches falsy errors).
      throw undefined;
    }

    if (url.pathname === '/api/history/restore' && request.method === 'POST') {
      const body = await readJsonBody(request);
      const docName = typeof body.docName === 'string' ? body.docName : 'default-doc';
      const id = typeof body.id === 'string' ? body.id : '';
      const update = getHistoryUpdate(docName, id);
      const serverDoc = instance.documents.get(docName);
      const applied = Boolean(update && serverDoc);
      if (update && serverDoc) {
        Y.applyUpdate(serverDoc, update);
        // Keep the persisted copy in sync so the next snapshot is current.
        documentStore.set(docName, Y.encodeStateAsUpdate(serverDoc));
      }
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ ok: true, applied }));
      throw undefined;
    }
  },
});

// Snapshot the stored document every 30 seconds per doc name.
setInterval(() => {
  for (const docName of documentStore.keys()) {
    const state = documentStore.get(docName);
    if (state) recordHistorySnapshot(docName, state);
  }
}, HISTORY_SNAPSHOT_INTERVAL_MS);

// Metrics endpoint - log every 30 seconds
setInterval(() => {
  const uptime = Math.round((Date.now() - metrics.startTime) / 1000);
  console.log(`[METRICS] Uptime: ${uptime}s | Active: ${metrics.activeConnections} | Total Conn: ${metrics.totalConnections} | Docs Loaded: ${metrics.documentsLoaded} | Docs Stored: ${metrics.documentsStored} | Bytes Out: ${metrics.totalBytesOut}`);
}, 30000);

server.listen().then(() => {
  console.log(`🚀 Hocuspocus server running on ws://localhost:1234`);
  console.log(`📊 Metrics logging every 30 seconds`);
});

// Export metrics for testing
export { metrics, documentStore, server };
