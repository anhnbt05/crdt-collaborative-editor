import { describe, expect, it } from 'vitest';
import { siteMetadata } from '../../client/vite/siteMetadata';

async function discoveryFiles(origin?: string) {
  const plugin = siteMetadata(origin);
  const assets: Record<string, string> = {};
  const hook = plugin.generateBundle;
  if (typeof hook !== 'function') throw new Error('Expected a bundle generation hook');
  await Reflect.apply(hook, { emitFile: (asset: { fileName: string; source: string }) => {
    assets[asset.fileName] = asset.source;
  } }, [{}, {}, false]);
  return assets;
}

describe('public discovery metadata', () => {
  it('emits a homepage-only sitemap and uses the configured HTTPS origin', async () => {
    const assets = await discoveryFiles('https://syncwrite.example/');
    expect(assets['sitemap.xml'].match(/<loc>.*?<\/loc>/g)).toEqual(['<loc>https://syncwrite.example/</loc>']);
    expect(assets['sitemap.xml']).not.toContain('?doc=');
    expect(assets['robots.txt']).toContain('Sitemap: https://syncwrite.example/sitemap.xml');
    const hook = siteMetadata('https://syncwrite.example').transformIndexHtml;
    if (typeof hook !== 'function') throw new Error('Expected an HTML transform hook');
    expect(await Reflect.apply(hook, undefined, [])).toEqual(expect.arrayContaining([
      expect.objectContaining({ tag: 'link', attrs: { rel: 'canonical', href: 'https://syncwrite.example/' } }),
      expect.objectContaining({ tag: 'meta', attrs: { property: 'og:url', content: 'https://syncwrite.example/' } }),
    ]));
  });

  it('does not invent a canonical domain or sitemap when SITE_URL is unset', async () => {
    const assets = await discoveryFiles();
    expect(assets['sitemap.xml']).toBeUndefined();
    expect(assets['robots.txt']).not.toContain('Sitemap:');
  });

  it.each([
    'http://syncwrite.example', 'https://user:secret@syncwrite.example',
    'https://syncwrite.example/documents', 'https://syncwrite.example/?doc=private', 'https://syncwrite.example/#document',
  ])('rejects an ambiguous public origin: %s', (origin) => {
    expect(() => siteMetadata(origin)).toThrow('SITE_URL');
  });
});
