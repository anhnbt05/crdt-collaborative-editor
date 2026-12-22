const scopeNames = ['app', 'ai', 'infrastructure', 'delivery', 'app_release', 'ai_release'];

function documentation(path) {
  if (/^(client\/public|client\/src|server\/src|ai\/src)\//.test(path)) return false;
  return path.startsWith('docs/') || /\.(md|rst)$/i.test(path)
    || path.startsWith('.github/ISSUE_TEMPLATE/')
    || ['.gitignore', '.editorconfig'].includes(path);
}

export function affectedScopes(paths, force = false) {
  const scopes = Object.fromEntries(scopeNames.map(name => [name, force]));
  const enable = (...names) => names.forEach(name => { scopes[name] = true; });
  for (const path of paths) {
    if (documentation(path)) continue;
    if (path === '.github/workflows/ci.yml' || path.startsWith('.github/actions/')
      || path.startsWith('scripts/ci/')) {
      enable(...scopeNames);
    } else if (path === '.github/workflows/ai-release.yml'
      || path === 'scripts/deploy-ai-render.mjs' || path.startsWith('scripts/render/')) {
      enable('ai', 'ai_release', 'delivery');
    } else if (path === 'scripts/publish-image.mjs') {
      enable('app', 'app_release', 'ai', 'ai_release', 'delivery');
    } else if (path.startsWith('ai/')) {
      enable('ai');
      if (!/^ai\/(tests|scripts)\//.test(path)) enable('ai_release');
    } else if (path.startsWith('infra/')) {
      enable('infrastructure', 'delivery');
    } else if (path.startsWith('tests/deployment/')) {
      enable('delivery');
    } else if (path.startsWith('tests/') || path.startsWith('client/e2e/')) {
      enable('app');
    } else if (/^(client|server|shared|third-party)\//.test(path)
      || ['Dockerfile', '.dockerignore', 'LICENSE', 'package.json', 'pnpm-lock.yaml',
        'pnpm-workspace.yaml', '.nvmrc', 'tsconfig.json'].includes(path)) {
      enable('app', 'app_release');
      if (!/^(client|server|shared)\//.test(path)) enable('delivery');
    } else if (path.startsWith('scripts/')) {
      enable('app', 'app_release', 'delivery', 'infrastructure');
    } else {
      // New build inputs must be classified before they can safely skip checks.
      enable(...scopeNames);
    }
  }
  return scopes;
}
