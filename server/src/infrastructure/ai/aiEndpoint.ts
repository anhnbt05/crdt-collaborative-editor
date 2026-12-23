export function aiEndpoint(value: string | undefined): string | undefined {
  if (!value) return;
  const url = new URL(value);
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== '/' ||
    (url.protocol !== 'https:' &&
      !(
        url.protocol === 'http:' &&
        ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
      ))
  )
    throw new Error(
      'AI_SERVICE_URL must be an HTTPS origin (HTTP loopback is allowed locally).',
    );
  return url.origin;
}
