import { documentStorageKey } from './documentStorageKey';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  CURRENT_CONTRACT,
  CollaborationContract,
  CompatibilityError,
  readContract,
  upgradeStoredContract,
} from '../../../../shared/compatibility';

/** Server-owned metadata, separate from client-writable CRDT state. */
export class DocumentContracts {
  private readonly loaded = new Map<string, Readonly<CollaborationContract>>();

  constructor(private readonly directory: string) {}

  private path(name: string): string {
    return join(this.directory, `${documentStorageKey(name)}.contract.json`);
  }

  get(name: string): Readonly<CollaborationContract> {
    const cached = this.loaded.get(name);
    if (cached) return cached;
    try {
      const contract = readContract(JSON.parse(readFileSync(this.path(name), 'utf8')));
      if (!contract) throw new CompatibilityError('invalid-document-contract');
      if (upgradeStoredContract(contract) !== contract) {
        this.set(name, CURRENT_CONTRACT);
        return this.loaded.get(name)!;
      }
      const stored = Object.freeze(contract);
      this.loaded.set(name, stored);
      return stored;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      // Schema 2 adds image nodes without rewriting existing schema 1 content.
      this.set(name, CURRENT_CONTRACT);
      return this.loaded.get(name)!;
    }
  }

  // Operator/test seam only: changing this metadata does not migrate content.
  set(name: string, value: CollaborationContract): void {
    const contract = readContract(value);
    if (!contract) throw new CompatibilityError('invalid-document-contract');
    mkdirSync(this.directory, { recursive: true });
    const target = this.path(name);
    const temporary = `${target}.${randomUUID()}.tmp`;
    try {
      writeFileSync(temporary, `${JSON.stringify(contract)}\n`, 'utf8');
      renameSync(temporary, target);
      this.loaded.set(name, Object.freeze(contract));
    } catch (error) {
      rmSync(temporary, { force: true });
      throw error;
    }
  }
}
