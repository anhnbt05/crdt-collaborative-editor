import { describe, expect, it } from 'vitest';
import { getDocumentTitle, parseDocumentInput } from '../../client/src/shared/utils/documentName';

describe('document names and collaboration links', () => {
  const origin = 'https://syncwrite.example';
  it('shows a named document title and preserves legacy document names', () => {
    expect(getDocumentTitle('Kế hoạch nhóm~725f5f96-a8d9-47db-9d14-61aa1df8f56f')).toBe('Kế hoạch nhóm');
    expect(getDocumentTitle('default-doc')).toBe('default-doc');
    expect(getDocumentTitle('725f5f96-a8d9-47db-9d14-61aa1df8f56f')).toBe('Tài liệu không tên');
    expect(getDocumentTitle('notes~unfinished')).toBe('notes~unfinished');
  });
  it('opens exact document identifiers from names and same-origin links', () => {
    const name = 'Kế hoạch & ý tưởng~725f5f96-a8d9-47db-9d14-61aa1df8f56f';
    expect(parseDocumentInput('  legacy/name  ', origin)).toBe('legacy/name');
    expect(parseDocumentInput(origin + '/?doc=' + encodeURIComponent(name) + '&user=Alice', origin)).toBe(name);
    expect(parseDocumentInput('?doc=default-doc', origin)).toBe('default-doc');
  });
  it('explains missing identifiers, invalid URLs and foreign links', () => {
    expect(() => parseDocumentInput(' ', origin)).toThrow('Nhập liên kết');
    expect(() => parseDocumentInput(origin + '/', origin)).toThrow('chưa có mã tài liệu');
    expect(() => parseDocumentInput('https://[invalid', origin)).toThrow('không hợp lệ');
    expect(() => parseDocumentInput('https://other.example/?doc=test', origin)).toThrow('SyncWrite này');
  });
});
