export type DocumentAdminErrorReason =
  | 'invalid-storage-key'
  | 'invalid-admin-query'
  | 'document-not-found'
  | 'delete-confirmation-required'
  | 'admin-storage-not-supported';

/** Application failures are translated to HTTP only by the transport adapter. */
export class DocumentAdminError extends Error {
  constructor(readonly reason: DocumentAdminErrorReason) {
    super(reason);
  }
}
