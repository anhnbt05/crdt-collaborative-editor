import { execFile } from 'node:child_process';
import { appendFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const blobUnavailable =
  /unknown blob|blob unknown|blob upload unknown|BLOB_UNKNOWN|BLOB_UPLOAD_UNKNOWN/i;

async function runDocker(args) {
  return exec('docker', args, { encoding: 'utf8', timeout: 120_000, maxBuffer: 8 * 1024 * 1024 });
}

export async function publishImage(
  env,
  { docker = runDocker, sleep = delay, log = console.log } = {},
) {
  if (env.GITHUB_REF !== 'refs/heads/main') throw new Error('Only main can publish images.');
  if (!/^[a-f0-9]{40}$/.test(env.GITHUB_SHA ?? ''))
    throw new Error('A full source SHA is required.');
  if (!/^[a-z0-9_-]+\/[a-z0-9._-]+$/i.test(env.GITHUB_REPOSITORY ?? ''))
    throw new Error('An owner/repository is required.');
  if (!env.GITHUB_OUTPUT || !env.GITHUB_STEP_SUMMARY)
    throw new Error('GitHub output and summary paths are required.');

  const component = env.IMAGE_COMPONENT ?? 'app';
  if (!['app', 'ai'].includes(component)) throw new Error('Unknown image component.');
  const localImage = component === 'ai' ? 'syncwrite-ai:ci' : 'syncwrite:ci';
  const suffix = component === 'ai' ? '-ai' : '';

  const inspect = async (reference) => {
    const { stdout } = await docker(['image', 'inspect', reference]);
    const images = JSON.parse(stdout);
    if (!Array.isArray(images) || images.length !== 1) throw new Error('Expected one local image.');
    return images[0];
  };
  const tested = await inspect(localImage);
  if (tested.Config?.Labels?.['org.opencontainers.image.revision'] !== env.GITHUB_SHA)
    throw new Error('The tested image revision does not match the source SHA.');
  if (
    !/^sha256:[a-f0-9]{64}$/.test(tested.Id ?? '') ||
    tested.Os !== 'linux' ||
    tested.Architecture !== 'amd64'
  )
    throw new Error('Expected a tested Linux amd64 image with a valid image ID.');

  const image = `ghcr.io/${env.GITHUB_REPOSITORY.toLowerCase()}${suffix}`;
  const tag = `${image}:sha-${env.GITHUB_SHA}`;
  await docker(['tag', localImage, tag]);

  async function registry(args) {
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      try {
        const result = await docker(args);
        if (result.stdout?.trim()) log(result.stdout.trimEnd());
        if (result.stderr?.trim()) log(result.stderr.trimEnd());
        return;
      } catch (error) {
        const message = [error.stdout, error.stderr, error.message].filter(Boolean).join('\n');
        log(message);
        // Retry registry blob propagation failures using the same tested image and reference.
        if (!blobUnavailable.test(message) || attempt === 4) throw error;
        log(
          `::warning::Registry blob unavailable during ${args[0]}. Retrying in ${attempt * 5}s (${attempt}/4).`,
        );
        await sleep(attempt * 5000);
      }
    }
  }

  await registry(['push', tag]);
  const pushed = await inspect(tag);
  const references = Array.isArray(pushed.RepoDigests)
    ? pushed.RepoDigests.filter(
        (value) => typeof value === 'string' && value.startsWith(`${image}@`),
      )
    : [];
  if (
    references.length !== 1 ||
    !/^sha256:[a-f0-9]{64}$/.test(references[0].slice(image.length + 1))
  )
    throw new Error('Expected one unambiguous registry digest for the published image.');
  const reference = references[0];
  await registry(['pull', reference]);
  if ((await inspect(reference)).Id !== tested.Id)
    throw new Error('The published image does not match the tested image ID.');

  const digest = reference.slice(image.length + 1);
  await appendFile(env.GITHUB_OUTPUT, `image=${image}\ndigest=${digest}\n`);
  await appendFile(
    env.GITHUB_STEP_SUMMARY,
    `Published and verified tested image ${reference} from ${env.GITHUB_SHA}.\n`,
  );
  return { image, digest };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await publishImage(process.env);
  } catch (error) {
    console.error(`Image publication failed: ${error.message}`);
    process.exitCode = 1;
  }
}
