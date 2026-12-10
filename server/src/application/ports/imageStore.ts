export interface StoredImage {
  bytes: Uint8Array;
  contentType: string;
}

export interface ImageStore {
  store(docId: string, bytes: Uint8Array, contentType: string): Promise<string>;
  load(path: string): Promise<StoredImage>;
}
