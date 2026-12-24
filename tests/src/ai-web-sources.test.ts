import { describe, expect, it } from 'vitest';
import { readWebSources } from '../../client/src/features/ai/model/sources';

describe('web search citations', () => {
  it('keeps actual web references and discards documents, duplicate URLs and unsafe links', () => {
    const source = { kind: 'web', title: 'Reference', url: 'https://example.org/facts' };
    expect(readWebSources([
      source,
      { ...source, title: 'Duplicate' },
      { document_id: 'private-doc', title: 'Private document' },
      { ...source, url: 'javascript:alert(1)' },
      { ...source, url: 'http://127.0.0.1/private' },
    ])).toEqual([{ ...source, title: 'Duplicate' }]);
    for (const url of ['https://user:pass@example.org', 'https://app.internal', 'http://localhost', 'https://example.org/\n']) {
      expect(readWebSources([{ ...source, url }])).toEqual([]);
    }
  });
});
