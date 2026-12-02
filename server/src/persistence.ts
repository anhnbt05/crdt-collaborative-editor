import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export interface DocumentPersistence {
  load(name: string): Promise<Uint8Array | undefined>;
  store(name: string, state: Uint8Array): Promise<void>;
}

/** One atomic binary Yjs state file per document. File names never contain user input. */
export class FileDocumentPersistence implements DocumentPersistence {
  private readonly pendingWrites = new Map<string, Promise<void>>();

  constructor(private readonly directory: string) {}

  private path(name: string): string {
    return join(this.directory, `${createHash('sha256').update(name).digest('hex')}.yjs`);
  }

  async load(name: string): Promise<Uint8Array | undefined> {
    await this.pendingWrites.get(name);
    try {
      return await readFile(this.path(name));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw error;
    }
  }

  async store(name: string, state: Uint8Array): Promise<void> {
    const previous = this.pendingWrites.get(name);
    const write = (async () => {
      await previous?.catch(() => undefined);
      await mkdir(this.directory, { recursive: true });
      const target = this.path(name);
      const temporary = `${target}.${randomUUID()}.tmp`;
      try {
        await writeFile(temporary, state);
        await rename(temporary, target);
      } catch (error) {
        await rm(temporary, { force: true });
        throw error;
      }
    })();
    this.pendingWrites.set(name, write);
    try {
      await write;
    } finally {
      if (this.pendingWrites.get(name) === write) this.pendingWrites.delete(name);
    }
  }
}
