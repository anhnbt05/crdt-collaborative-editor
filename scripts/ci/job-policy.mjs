const scopeEnabled = (scopes, name) => scopes[name] === 'true';

export function requiredAppJobs({ scopes, mainDelivery, azureEnabled }) {
  for (const name of ['app', 'ai', 'infrastructure', 'delivery', 'app_release', 'ai_release']) {
    if (!['true', 'false'].includes(scopes[name])) throw new Error(`Invalid ${name} scope.`);
  }
  const required = ['changes', 'secrets'];
  if (scopeEnabled(scopes, 'app')) required.push('quality', 'browser', 'container');
  if (scopeEnabled(scopes, 'ai')) required.push('ai', 'ai-release');
  if (scopeEnabled(scopes, 'infrastructure')) required.push('infrastructure');
  if (scopeEnabled(scopes, 'delivery')) required.push('delivery');
  if (mainDelivery && scopeEnabled(scopes, 'app_release')) {
    required.push('publish');
    if (azureEnabled) required.push('deploy');
  }
  return required;
}

export function requiredAiJobs({ mainDelivery, publish, renderConfigured }) {
  const required = ['container'];
  if (mainDelivery && publish) {
    required.push('publish');
    if (renderConfigured) required.push('deploy');
  }
  return required;
}

export function jobFailures(needs, required) {
  const failures = new Map();
  for (const [name, job] of Object.entries(needs)) {
    if (job.result === 'failure' || job.result === 'cancelled')
      failures.set(name, `${name}: ${job.result}`);
  }
  for (const name of required) {
    const result = needs[name]?.result ?? 'missing';
    if (result !== 'success') failures.set(name, `${name}: required success, received ${result}`);
  }
  return [...failures.values()];
}
