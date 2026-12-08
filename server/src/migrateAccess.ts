import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { FileDocumentAccessStore } from './documentAccess';
import { FileDocumentPersistence } from './persistence';
import type { VerifiedIdentity } from './auth';

interface OwnershipAssignment {
  docName: string;
  owner: VerifiedIdentity;
}

export async function migrateAccess(directory: string, mapping?: string, apply = false) {
  const access = new FileDocumentAccessStore(directory);
  const persistence = new FileDocumentPersistence(directory);
  if (mapping) {
    const input: unknown = JSON.parse(await readFile(mapping, 'utf8'));
    if (!Array.isArray(input)) throw new Error('Mapping must be an array of { docName, owner: { issuer, subject } }');
    const assignments: OwnershipAssignment[] = [];
    for (const entry of input) {
      if (!entry || typeof entry.docName !== 'string' || !entry.docName ||
        typeof entry.owner?.issuer !== 'string' || !entry.owner.issuer ||
        typeof entry.owner?.subject !== 'string' || !entry.owner.subject) throw new Error('Invalid ownership mapping');
      if (!await persistence.loadRecord(entry.docName)) throw new Error('Mapped document does not exist');
      assignments.push({ docName: entry.docName, owner: { issuer: entry.owner.issuer, subject: entry.owner.subject } });
    }
    if (new Set(assignments.map((entry) => entry.docName)).size !== assignments.length) throw new Error('Duplicate document in mapping');
    await access.migrateOwners(assignments, apply);
    return { applied: apply, assignments };
  }
  const names = new Map<string, string>();
  let histories: string[] = [];
  try { histories = await readdir(join(directory, 'history')); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  for (const hash of histories.filter((value) => /^[a-f0-9]{64}$/.test(value))) {
    const entries = JSON.parse(await readFile(join(directory, 'history', hash, 'index.json'), 'utf8')) as Array<{ docName: string }>;
    const name = entries[0]?.docName;
    if (typeof name === 'string' && createHash('sha256').update(name).digest('hex') === hash) names.set(hash, name);
  }
  const files = await readdir(directory);
  const documents = [];
  for (const file of files.filter((value) => /^[a-f0-9]{64}\.yjs$/.test(value))) {
    const hash = file.slice(0, -4);
    const docName = names.get(hash) ?? null;
    documents.push({ hash, docName, owned: docName ? await access.hasDocument(docName) : null });
  }
  return { documents };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const mapping = process.argv[2] === 'inventory' ? undefined : process.argv[2];
  if (!process.argv[2]) throw new Error('Usage: migrateAccess.ts inventory | mapping.json [--apply]');
  migrateAccess(resolve(process.env.CRDT_DATA_DIR ?? 'data'), mapping, process.argv.includes('--apply'))
    .then((result) => console.log(JSON.stringify(result, null, 2)))
    .catch((error: Error) => { console.error(error.message); process.exitCode = 1; });
}
