/** Validate the source and public origin before activating or accepting a release. */
export function assertReleaseIdentity(manifest, commit, hostname) {
  if (typeof commit !== 'string' || !/^[a-f0-9]{40}$/.test(commit)) {
    throw new Error('A full source SHA is required.');
  }
  const labels = typeof hostname === 'string' ? hostname.split('.') : [];
  if (hostname?.length > 253 || labels.length < 2 ||
      labels.some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) {
    throw new Error('A valid public hostname is required.');
  }
  if (manifest?.development !== false) {
    throw new Error('A production release manifest is required.');
  }
  if (manifest.buildId !== commit) {
    throw new Error('Release source SHA does not match the expected commit.');
  }
  if (manifest.siteUrl !== `https://${hostname}`) {
    throw new Error('Release origin does not match the configured HTTPS hostname.');
  }
}
