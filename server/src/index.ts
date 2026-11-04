import { Hocuspocus, onConnectPayload, onDisconnectPayload, onLoadDocumentPayload, onStoreDocumentPayload } from '@hocuspocus/server';
import * as Y from 'yjs';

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
});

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
