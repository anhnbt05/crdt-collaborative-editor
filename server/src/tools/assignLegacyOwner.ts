import { resolve } from 'node:path';
import { DocumentCatalog } from '../infrastructure/persistence/documentCatalog';
import { documentStorageKey } from '../infrastructure/persistence/documentStorageKey';
import { FileAccessService } from '../infrastructure/security/fileAccess';

const [directory, docName, ownerEmail] = process.argv.slice(2);
if (!directory || !docName || !ownerEmail)
  throw new Error('Usage: assignLegacyOwner <data-directory> <document-id> <owner-email>');
const root = resolve(directory);
const catalog = new DocumentCatalog(root);
try {
  const entry = (await catalog.list()).find(
    (d) => d.storageKey === documentStorageKey(docName) && d.deletedAt === null,
  );
  if (!entry) throw new Error('Active legacy document not found');
  new FileAccessService(root).assignLegacy(docName, ownerEmail);
  console.log('Legacy document assigned with Restricted access.');
} finally {
  await catalog.close();
}
