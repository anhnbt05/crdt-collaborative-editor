import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { AiCreationKeys } from '../../application/ports/aiDocuments';
import { RequestError } from '../../domain/requestError';

interface Intent {
  actor: string;
  action: string;
  fingerprint: string;
  document: string;
  expires: number;
}

/** Reserve a document ID before creating its SQL owner record, so retries cannot create duplicates. */
export class FileAiCreationKeys implements AiCreationKeys {
  private pending = Promise.resolve();
  constructor(private readonly directory: string) {}

  async reserve(
    actor: string,
    action: string,
    fingerprint: string,
  ): Promise<string> {
    let result!: string;
    const task = this.pending.then(async () => {
      const path = join(this.directory, 'ai-creation-intents.json');
      let intents: Intent[] = [];
      try {
        intents = JSON.parse(await readFile(path, 'utf8'));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
      if (!Array.isArray(intents))
        throw new Error('Invalid AI creation journal');
      intents = intents.filter((item) => item.expires > Date.now());
      const existing = intents.find(
        (item) => item.actor === actor && item.action === action,
      );
      if (existing) {
        if (existing.fingerprint !== fingerprint)
          throw new RequestError(409, 'action_payload_changed');
        result = existing.document;
        return;
      }
      if (intents.length >= 2048)
        throw new RequestError(429, 'agent_rate_limited');
      result = randomUUID();
      intents.push({
        actor,
        action,
        fingerprint,
        document: result,
        expires: Date.now() + 86400_000,
      });
      await mkdir(this.directory, { recursive: true });
      const temporary = `${path}.${randomUUID()}.tmp`;
      try {
        await writeFile(temporary, JSON.stringify(intents), { mode: 0o600 });
        await rename(temporary, path);
      } finally {
        await rm(temporary, { force: true });
      }
    });
    this.pending = task.catch(() => {});
    await task;
    return result;
  }
}
