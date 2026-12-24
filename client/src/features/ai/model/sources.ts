export interface WebSource {
  kind: 'web';
  title: string;
  url: string;
}

export function readWebSources(value: unknown): WebSource[] {
  if (!Array.isArray(value)) return [];
  const sources = new Map<string, WebSource>();
  for (const candidate of value.slice(0, 5)) {
    if (!candidate || typeof candidate !== 'object') continue;
    const { kind, title, url } = candidate;
    if (kind !== 'web' || typeof title !== 'string' || typeof url !== 'string')
      continue;
    if (
      !title.trim() || title.length > 200 || url.length > 2048 ||
      /[\s\\\u0000-\u001f]/.test(url)
    ) continue;
    try {
      const parsed = new URL(url);
      if (
        !['http:', 'https:'].includes(parsed.protocol) ||
        parsed.username || parsed.password
      ) continue;
      if (!/^[a-z\d-]+(?:\.[a-z\d-]+)*\.[a-z][a-z\d-]*$/i.test(parsed.hostname))
        continue;
      if (/\.(localhost|local|internal)$/i.test(parsed.hostname)) continue;
      sources.set(url, { kind, title, url });
    } catch {
      continue;
    }
  }
  return [...sources.values()];
}
