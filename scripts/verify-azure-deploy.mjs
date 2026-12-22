import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function assertAzureDeployment(result, marker) {
  const entries = Array.isArray(result?.value) ? result.value : [];
  const lines = entries.flatMap((entry) =>
    typeof entry.message === 'string' ? entry.message.split(/\r?\n/) : [],
  );
  const failures = lines
    .map((line) => /^SYNCWRITE_DEPLOY_FAILURE stage=([a-z-]+) exit=(\d+)$/.exec(line))
    .filter(Boolean);
  const failedStatus = entries.some(
    (entry) => entry.level?.toLowerCase() === 'error' || /(?:^|\/)failed$/i.test(entry.code ?? ''),
  );
  if (
    typeof marker === 'string' &&
    marker.length > 0 &&
    lines.includes(marker) &&
    failures.length === 0 &&
    !failedStatus
  )
    return;

  // Report known deployment metadata only. Guest output can contain application secrets.
  const failure = failures.find((match) => match[1] !== 'activate-image') ?? failures[0];
  const missing = lines
    .filter((line) => line.startsWith('Deployment configuration missing: '))
    .flatMap(
      (line) =>
        line.match(
          /\b(?:DATABASE_(?:DIRECT_)?URL|BETTER_AUTH_(?:URL|SECRET)|GOOGLE_CLIENT_(?:ID|SECRET)|CRDT_ALLOWED_ORIGINS|email sender)\b/g,
        ) ?? [],
    );
  const stage = failure ? ` at ${failure[1]} (exit ${failure[2]})` : '';
  const configuration =
    missing.length > 0
      ? ` Check /etc/syncwrite/server.env: ${[...new Set(missing)].join(', ')}.`
      : '';
  throw new Error(
    `Azure guest deployment failed${stage}.${configuration} No success was confirmed. Inspect the VM Run Command logs privately. The previous release may have been restored.`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    assertAzureDeployment(JSON.parse(readFileSync(process.argv[2], 'utf8')), process.argv[3]);
  } catch (error) {
    console.error(
      error instanceof SyntaxError
        ? 'Azure returned an invalid deployment response.'
        : error.message,
    );
    process.exitCode = 1;
  }
}
