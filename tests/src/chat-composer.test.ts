import { describe, expect, it } from 'vitest';
import { CHAT_IMAGE_TYPES, insertMessageTable, MAX_MESSAGE_LENGTH } from '../../client/src/features/ai/model/composer';
import { parseReply } from '../../client/src/features/ai/infrastructure/replyMarkdown';
import { imageFileError } from '../../client/src/shared/utils/imageFile';
import { markdownTable } from '../../client/src/shared/utils/markdown';
import { MAX_IMAGE_BYTES } from '../../shared/images';

describe('chat composition', () => {
  it('inserts a table in place of selected text and leaves the cursor before the suffix', () => {
    const next = insertMessageTable('Trước ~ Sau', 5, 8, [['Tên', 'Điểm'], ['A | B']]);
    expect(next?.value).toBe('Trước\n\n| Tên | Điểm |\n| --- | --- |\n| A \\| B |  |\n\nSau');
    expect(next?.value.slice(next.cursor)).toBe('Sau');
  });

  it('rejects oversized messages including sparse grids that expand when padded', () => {
    expect(insertMessageTable('x'.repeat(MAX_MESSAGE_LENGTH), 0, 0, [['A']])).toBeNull();
    expect(insertMessageTable('', 0, 0, [Array(100).fill(''), ...Array(100).fill([''])])).toBeNull();
  });

  it('round trips a Markdown table with escaped pipes and aligned columns through the reply parser', () => {
    const table = markdownTable([['Tên', 'Điểm'], ['A | B', '9']], ['center', 'right']);
    const reply = parseReply(table).firstChild!;
    expect(reply.type.name).toBe('table');
    const row = reply.lastChild!.firstChild!;
    expect(row.firstChild!.textContent).toBe('A | B');
    expect(row.firstChild!.attrs.align).toBe('center');
    expect(row.lastChild!.attrs.align).toBe('right');
  });

  it('shares file limits while reserving GIF uploads for the document editor', () => {
    const gif = { type: 'image/gif', size: 24 };
    expect(imageFileError(gif)).toBeNull();
    expect(imageFileError(gif, CHAT_IMAGE_TYPES)).toBe('invalid_image');
    for (const type of CHAT_IMAGE_TYPES) {
      expect(imageFileError({ type, size: MAX_IMAGE_BYTES }, CHAT_IMAGE_TYPES)).toBeNull();
      expect(imageFileError({ type, size: MAX_IMAGE_BYTES + 1 }, CHAT_IMAGE_TYPES)).toBe('body_too_large');
    }
  });
});
