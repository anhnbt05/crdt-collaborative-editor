/** Unique lowercase words. Indexing and querying must share this definition. */
export function searchTerms(text: string): string[] {
  const words = text.normalize('NFC').toLowerCase().match(/[\p{L}\p{N}]+/gu);
  return [...new Set(words)];
}
