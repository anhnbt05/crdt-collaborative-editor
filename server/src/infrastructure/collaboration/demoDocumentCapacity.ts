import { documentStorageKey } from '../persistence/documentStorageKey';
import { readdir } from 'node:fs/promises';

/** Demo room capacity includes persisted rooms and reservations across concurrent connects. */
export class DemoDocumentCapacity {
  private readonly rooms: Promise<Set<string>>;

  constructor(
    directory: string,
    private readonly limit: number,
    excluded: Promise<Set<string>> = Promise.resolve(new Set()),
  ) {
    this.rooms = Promise.all([
      readdir(directory).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return [];
        throw error;
      }),
      excluded,
    ]).then(
      ([files, excludedKeys]) =>
        new Set(
          files
            .filter((file) => /^[a-f0-9]{64}\.yjs$/.test(file))
            .map((file) => file.slice(0, -4))
            .filter((key) => !excludedKeys.has(key)),
        ),
    );
    void this.rooms.catch(() => {});
  }

  async releaseStorageKey(storageKey: string): Promise<void> {
    (await this.rooms).delete(storageKey);
  }

  async reserve(name: string): Promise<void> {
    const rooms = await this.rooms;
    const id = documentStorageKey(name);
    if (rooms.has(id)) return;
    if (rooms.size >= this.limit) throw { code: 1013, reason: 'demo-capacity-reached' };
    rooms.add(id);
  }
}
