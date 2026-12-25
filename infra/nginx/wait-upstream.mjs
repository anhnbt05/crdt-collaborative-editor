import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

/** A proxy fixture must be healthy before assertions can distinguish proxy failures. */
export async function waitForUpstream(url, pid, { timeoutMs = 30_000 } = {}) {
  if (!Number.isSafeInteger(pid) || pid <= 0) throw new Error('Invalid upstream process ID');
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      process.kill(pid, 0);
    } catch (error) {
      if (error.code !== 'EPERM') throw new Error('Fixture upstream exited before becoming ready');
    }
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(Math.max(1, Math.min(1000, deadline - Date.now()))),
      });
      await response.body?.cancel();
      if (response.ok) return;
    } catch {
      // Startup connection errors and transient HTTP failures stay within the deadline.
    }
    await delay(Math.min(100, Math.max(0, deadline - Date.now())));
  }
  throw new Error(`Timed out waiting for fixture upstream at ${url}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await waitForUpstream(process.argv[2], Number(process.argv[3])).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
