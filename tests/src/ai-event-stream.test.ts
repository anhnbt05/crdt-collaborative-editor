import { describe, expect, it } from 'vitest';
import { EventStreamParser } from '../../client/src/features/ai/api/eventStream';
import { aiErrorMessage } from '../../client/src/features/ai/model/messages';

describe('assistant event stream parser', () => {
  it('localizes errors and distinguishes model configuration from quota failures', () => {
    expect(aiErrorMessage('gemini_rate_limited')).toContain('429');
    expect(aiErrorMessage('agent_busy')).toContain('Hàng chờ');
    expect(aiErrorMessage('agent_busy')).not.toContain('429');
    expect(aiErrorMessage('gemini_model_not_found')).toContain('Không tìm thấy model');
    expect(aiErrorMessage('gemini_quota_unavailable')).toContain('hạn mức bằng 0');
    expect(aiErrorMessage('unknown')).toContain('Vui lòng thử lại');
  });
  it('handles split CRLF frames and preserves multilingual text', () => {
    const parser = new EventStreamParser();
    expect(parser.push('event: delta\r\ndata: {"text":"Xin chào 🌱"}\r')).toEqual([]);
    expect(parser.push('\n\r\n')).toEqual([{ event: 'delta', data: { text: 'Xin chào 🌱' } }]);
    expect(parser.push('event: done\ndata: {"text":"Xin chào 🌱","status":"completed"}\n\n')).toHaveLength(1);
  });

  it('accepts coalesced events and rejects malformed delta payloads', () => {
    const parser = new EventStreamParser();
    expect(parser.push('event: delta\ndata: {"text":"one"}\n\nevent: delta\ndata: {"text":"two"}\n\n')).toHaveLength(2);
    expect(() => parser.push('event: delta\ndata: {"text":42}\n\n')).toThrow('stream_failed');
  });
});
