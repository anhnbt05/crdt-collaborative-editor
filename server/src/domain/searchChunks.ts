/** Keep source offsets and prefer paragraph/sentence boundaries over arbitrary cuts. */
export function searchChunks(text: string): Array<{ start: number; text: string }> {
  const chunks: Array<{ start: number; text: string }> = [];
  const maximum = 1200;
  const overlap = 160;
  let start = 0;
  while (start < text.length) {
    while (start < text.length && /\s/u.test(text[start])) start++;
    if (start === text.length) break;
    let end = Math.min(start + maximum, text.length);
    if (end < text.length) {
      const window = text.slice(start, end);
      const boundary = Math.max(window.lastIndexOf('\n'), window.lastIndexOf('. '));
      if (boundary >= maximum / 2) end = start + boundary + 1;
      // Do not split a UTF-16 surrogate pair.
      if (/[\uD800-\uDBFF]/u.test(text[end - 1])) end--;
    }
    chunks.push({ start, text: text.slice(start, end) });
    if (end === text.length) break;
    start = Math.max(start + 1, end - overlap);
    if (/[\uDC00-\uDFFF]/u.test(text[start])) start++;
  }
  return chunks;
}
