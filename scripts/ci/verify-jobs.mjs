import { appendFile } from 'node:fs/promises';
import { jobFailures, requiredAiJobs, requiredAppJobs } from './job-policy.mjs';

async function verify() {
  const kind = process.argv[2];
  if (!['app', 'ai'].includes(kind)) throw new Error('Expected app or ai workflow.');
  if (kind === 'ai' && !['true', 'false'].includes(process.env.PUBLISH_AI))
    throw new Error('Expected an explicit AI publication policy.');
  const needs = JSON.parse(process.env.WORKFLOW_NEEDS ?? '{}');
  const mainDelivery = process.env.GITHUB_REF === 'refs/heads/main'
    && process.env.GITHUB_EVENT_NAME !== 'pull_request';
  const required = kind === 'app'
    ? requiredAppJobs({
      scopes: needs.changes?.outputs ?? {},
      mainDelivery,
      azureEnabled: process.env.DEPLOY_ENABLED === 'true',
    })
    : requiredAiJobs({
      mainDelivery,
      publish: process.env.PUBLISH_AI === 'true',
      renderConfigured: !!process.env.RENDER_AI_SERVICE_ID,
    });
  const failures = jobFailures(needs, required);
  const summary = `Required ${kind} jobs: ${required.join(', ')}.\n`
    + (failures.length ? failures.map(value => `- ${value}`).join('\n') : 'Every required job succeeded.')
    + '\n';
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, summary);
  if (failures.length) {
    failures.forEach(value => console.error(`::error::${value}`));
    process.exitCode = 1;
  } else console.log(summary.trim());
}

verify().catch(() => {
  console.error('::error::Unable to verify required workflow results.');
  process.exitCode = 1;
});
