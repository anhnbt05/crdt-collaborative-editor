import { execFileSync } from 'node:child_process';
import { cpus, totalmem } from 'node:os';

/** Record the actual source state; never label a modified checkout as a clean commit. */
export function sourceEnvironment() {
  let commit: string | null = null;
  let dirty: boolean | null = null;
  try {
    commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    dirty = execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim().length > 0;
  } catch { /* Source archives may not contain Git metadata. */ }
  return {
    commit,
    dirty,
    cpuModel: cpus()[0]?.model ?? 'unknown',
    logicalCpuCount: cpus().length,
    systemMemoryBytes: totalmem(),
    transport: 'loopback WebSocket; no network shaping',
  };
}
