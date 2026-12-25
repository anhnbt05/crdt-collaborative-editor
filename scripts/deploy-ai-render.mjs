import { appendFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { RenderClient } from './render/client.mjs';

const pendingStatuses = new Set([
  'created', 'queued', 'build_in_progress', 'pre_deploy_in_progress', 'update_in_progress',
]);
const failedStatuses = new Set([
  'build_failed', 'pre_deploy_failed', 'update_failed', 'canceled', 'deactivated',
]);

function configuration(env) {
  if (env.GITHUB_REF !== 'refs/heads/main' || env.GITHUB_EVENT_NAME === 'pull_request')
    throw new Error('Only main can deploy the AI image.');
  if (!/^[a-f0-9]{40}$/.test(env.GITHUB_SHA ?? ''))
    throw new Error('A full source SHA is required.');
  if (!/^[a-z0-9_-]+\/[a-z0-9._-]+$/i.test(env.GITHUB_REPOSITORY ?? ''))
    throw new Error('An owner/repository is required.');
  const repository = `ghcr.io/${env.GITHUB_REPOSITORY.toLowerCase()}-ai`;
  const reference = env.IMAGE_REFERENCE ?? '';
  if (!reference.startsWith(repository + '@')
    || !/^sha256:[a-f0-9]{64}$/.test(reference.slice(repository.length + 1)))
    throw new Error('Expected this repository\'s AI image pinned to a sha256 digest.');
  if (!/^srv-[a-z0-9]+$/.test(env.RENDER_AI_SERVICE_ID ?? ''))
    throw new Error('RENDER_AI_SERVICE_ID must identify the existing Render service.');
  if (!env.RENDER_AI_API_KEY?.trim())
    throw new Error('RENDER_AI_API_KEY must be configured as a GitHub Actions secret.');
  if (!env.GITHUB_STEP_SUMMARY)
    throw new Error('A GitHub step summary path is required.');
  if (env.SEARCH_EMBEDDING_SERVICE_TOKEN && !/^[\x21-\x7e]{32,256}$/.test(env.SEARCH_EMBEDDING_SERVICE_TOKEN))
    throw new Error('Embedding service token requires 32–256 printable ASCII characters.');
  return { reference, serviceId: env.RENDER_AI_SERVICE_ID };
}

export async function deployAi(
  env,
  { request = fetch, sleep = delay, now = Date.now, writeSummary = appendFile } = {},
) {
  const { reference, serviceId } = configuration(env);
  const client = new RenderClient(env.RENDER_AI_API_KEY, { request, sleep });
  const service = await client.getService(serviceId);
  if (service?.id !== serviceId || service.type !== 'web_service'
    || service.serviceDetails?.plan !== 'free')
    throw new Error('AI deployment requires the configured existing Free web service.');

  if (env.SEARCH_EMBEDDING_SERVICE_TOKEN) {
    await client.setEnvironmentVariable(serviceId, 'SEARCH_EMBEDDING_SERVICE_TOKEN', env.SEARCH_EMBEDDING_SERVICE_TOKEN);
  }
  let deployment = await client.deploy(serviceId, reference);
  const deployId = deployment?.id;
  if (!/^dep-[a-z0-9]+$/.test(deployId ?? ''))
    throw new Error('Render did not return a valid deployment ID. Check Render before rerunning.');
  const deadline = now() + 8 * 60_000;
  while (true) {
    if (deployment?.id !== deployId)
      throw new Error('Render returned a different deployment ID.');
    if (deployment.status === 'live') {
      if (deployment.image?.ref !== reference)
        throw new Error('The live Render deployment did not confirm the expected image digest.');
      await writeSummary(env.GITHUB_STEP_SUMMARY,
        `AI deployment ${deployId} is live on Render (${serviceId}).\nImage: ${reference}\nSource: ${env.GITHUB_SHA}\n`);
      return { deployId, serviceId, reference };
    }
    if (failedStatuses.has(deployment.status))
      throw new Error(`Render AI deployment ${deployment.status}. Check the service deploy logs.`);
    if (!pendingStatuses.has(deployment.status))
      throw new Error('Render returned an unknown deployment status.');
    if (now() >= deadline)
      throw new Error('Render AI deployment timed out. Check Render before rerunning; it may still finish.');
    await sleep(10_000);
    if (now() >= deadline)
      throw new Error('Render AI deployment timed out. Check Render before rerunning; it may still finish.');
    deployment = await client.getDeploy(serviceId, deployId);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await deployAi(process.env);
  } catch (error) {
    console.error(`AI deployment failed: ${error.message}`);
    process.exitCode = 1;
  }
}
