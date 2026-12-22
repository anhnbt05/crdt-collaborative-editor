import { execFileSync } from 'node:child_process';
import { appendFile, readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { affectedScopes } from './scopes.mjs';

const commit = /^[a-f0-9]{40}$/;

export function changedPaths(eventName, event, head, git) {
  if (eventName === 'workflow_dispatch') return null;
  let base;
  if (eventName === 'pull_request') {
    base = event.pull_request?.base?.sha;
    head = event.pull_request?.head?.sha;
    if (!commit.test(base ?? '') || !commit.test(head ?? '')) return null;
    try {
      base = git(['merge-base', base, head]).trim();
    } catch {
      return null;
    }
  } else if (eventName === 'push') {
    base = event.before;
  } else {
    return null;
  }
  if (!commit.test(base ?? '') || /^0+$/.test(base) || !commit.test(head ?? '')) return null;
  try {
    return git(['diff', '--name-only', '--no-renames', '-z', base, head, '--'])
      .split('\0').filter(Boolean);
  } catch {
    // Force-pushed history can leave the previous commit unavailable on the runner.
    return null;
  }
}

async function main(env) {
  const event = JSON.parse(await readFile(env.GITHUB_EVENT_PATH, 'utf8'));
  const git = args => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  const paths = changedPaths(env.GITHUB_EVENT_NAME, event, env.GITHUB_SHA, git);
  const scopes = affectedScopes(paths ?? [], paths === null);
  await appendFile(env.GITHUB_OUTPUT,
    Object.entries(scopes).map(([name, value]) => `${name}=${value}\n`).join(''));
  const rows = Object.entries(scopes).map(([name, value]) => `| ${name} | ${value ? 'Run' : 'Skip'} |`);
  await appendFile(env.GITHUB_STEP_SUMMARY,
    `Changed files: ${paths === null ? 'full validation requested' : paths.length}\n\n`
    + `| Component | Decision |\n| --- | --- |\n${rows.join('\n')}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.env);
}
