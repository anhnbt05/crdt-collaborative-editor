import type { Hocuspocus, Document } from '@hocuspocus/server';
import { DocumentDeletedError } from '../../../../shared/documentAdmin';
import type { CollaborationSessions, LiveDocumentSession } from '../../application/ports/collaborationSessions';
import { documentStorageKey } from '../persistence/documentStorageKey';
import { documentTitle } from './documentTitle';

export class HocuspocusSessions implements CollaborationSessions {
  constructor(private readonly server: Pick<Hocuspocus, 'documents' | 'unloadDocument'>) {}

  private session(document: Document | undefined): LiveDocumentSession | undefined {
    if (!document) return undefined;
    return {
      docId: document.name,
      title: documentTitle(document),
      connectedUsers: document.getConnectionsCount(),
      disconnectForDeletion: () =>
        document.getConnections().forEach((connection) => {
          connection.readOnly = true;
          connection.close(new DocumentDeletedError());
        }),
      unload: async () => {
        await this.server.unloadDocument(document);
      },
    };
  }

  findByDocumentId(docId: string) {
    return this.session(this.server.documents.get(docId));
  }
  findByStorageKey(storageKey: string) {
    return this.session(
      [...this.server.documents.values()].find((document) => documentStorageKey(document.name) === storageKey),
    );
  }
}
