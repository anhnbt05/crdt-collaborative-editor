import type { StreamEvent } from '../model/chat';

/** Incremental UTF-8 decoding happens in the caller; this parser handles split SSE frames. */
export class EventStreamParser {
  private buffer = '';

  push(text: string): StreamEvent[] {
    this.buffer = (this.buffer + text).replace(/\r\n/g, '\n');
    if (this.buffer.length > 1024 * 1024) throw new Error('stream_failed');
    const events: StreamEvent[] = [];
    let boundary: number;
    while ((boundary = this.buffer.indexOf('\n\n')) !== -1) {
      const frame = this.buffer.slice(0, boundary);
      this.buffer = this.buffer.slice(boundary + 2);
      const lines = frame.split('\n');
      const kind = lines.find(line => line.startsWith('event:'))?.slice(6).trim();
      const data = lines.filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n');
      if (!kind || !data) continue;
      if (!['start', 'delta', 'tool', 'done', 'error'].includes(kind)) continue;
      const payload: unknown = JSON.parse(data);
      if (!payload || typeof payload !== 'object') throw new Error('stream_failed');
      if (kind === 'delta' && (!('text' in payload) || typeof payload.text !== 'string')) throw new Error('stream_failed');
      if (kind === 'error' && (!('error' in payload) || typeof payload.error !== 'string')) throw new Error('stream_failed');
      events.push({ event: kind, data: payload } as StreamEvent);
    }
    return events;
  }
}
