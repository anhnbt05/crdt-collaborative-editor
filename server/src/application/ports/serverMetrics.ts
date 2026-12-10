/** Operational counters exposed by the HTTP metrics endpoint. */
export interface ServerMetrics {
  totalConnections: number;
  activeConnections: number;
  totalMessages: number;
  messagesIn: number;
  messagesOut: number;
  totalBytesIn: number;
  totalBytesOut: number;
  persistenceBytesWritten: number;
  documentsLoaded: number;
  documentsStored: number;
  startTime: number;
}
