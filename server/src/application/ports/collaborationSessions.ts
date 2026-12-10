/** A captured live session keeps cleanup tied to the document fenced for deletion. */
export interface LiveDocumentSession {
  readonly docId: string;
  readonly title: string;
  readonly connectedUsers: number;
  disconnectForDeletion(): void;
  unload(): Promise<void>;
}

export interface CollaborationSessions {
  findByDocumentId(docId: string): LiveDocumentSession | undefined;
  findByStorageKey(storageKey: string): LiveDocumentSession | undefined;
}
