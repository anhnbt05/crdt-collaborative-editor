import type { Plugin } from 'vite';

/** Emit deployment-specific discovery files without inventing a public domain. */
export function siteMetadata(
  siteUrl?: string,
  release?: { version?: string; buildId?: string; development: boolean },
): Plugin {
  let origin: string | undefined;
  if (siteUrl) {
    const url = new URL(siteUrl);
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== '/'
    ) {
      throw new Error('SITE_URL must be a public HTTPS origin without a path, query or credentials');
    }
    origin = url.origin;
  }
  const escape = (value: string) =>
    value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  return {
    name: 'syncwrite-site-metadata',
    transformIndexHtml() {
      if (!origin) return [];
      return [
        { tag: 'link', attrs: { rel: 'canonical', href: `${origin}/` }, injectTo: 'head' },
        { tag: 'meta', attrs: { property: 'og:url', content: `${origin}/` }, injectTo: 'head' },
        {
          tag: 'meta',
          attrs: { property: 'og:image', content: `${origin}/pwa-512x512.png` },
          injectTo: 'head',
        },
      ];
    },
    generateBundle() {
      if (release && !release.development)
        this.emitFile({
          type: 'asset',
          fileName: 'release.json',
          source: JSON.stringify({ ...release, siteUrl: origin ?? null }) + '\n',
        });
      this.emitFile({
        type: 'asset',
        fileName: 'robots.txt',
        source: `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /collaboration\n${origin ? `Sitemap: ${origin}/sitemap.xml\n` : ''}`,
      });
      if (origin)
        this.emitFile({
          type: 'asset',
          fileName: 'sitemap.xml',
          source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${escape(origin)}/</loc></url></urlset>\n`,
        });
    },
  };
}
