/** Operations history needs from a collaborative document, without exposing Yjs or transport types. */
export interface HistoryDocuments<Document> {
  create(): Document;
  apply(document: Document, update: Uint8Array, origin?: string): void;
  encode(document: Document): Uint8Array;
  destroy(document: Document): void;
  observeTransactions(document: Document, listener: () => void): void;
  contentHash(document: Document): string;
  hasContent(document: Document): boolean;
  fontId(document: Document): string;
  authorNames(document: Document, ids: string[]): string[];
  preview(update: Uint8Array): { html: string; fontId: string };
  restore(document: Document, update: Uint8Array): void;
  compare(from: Uint8Array, to: Uint8Array): { html: string; hasChanges: boolean };
}

export interface HistoryRuntime<Document> {
  documents: HistoryDocuments<Document>;
  newToken(): string;
}
