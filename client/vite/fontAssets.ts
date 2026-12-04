import type { Plugin, ViteDevServer } from 'vite';

function allowSandboxedFontRequests({ middlewares }: Pick<ViteDevServer, 'middlewares'>) {
  middlewares.use((request, response, next) => {
    // Sandboxed history iframes have an opaque origin, even for local font URLs.
    // Set this for every font response so precached responses carry it as well.
    if (/\.(?:woff2?)(?:\?|$)/i.test(request.url ?? '')) {
      response.setHeader('Access-Control-Allow-Origin', '*');
    }
    next();
  });
}

export function fontAssets(): Plugin {
  return {
    name: 'font-assets-cors',
    configureServer: allowSandboxedFontRequests,
    configurePreviewServer: allowSandboxedFontRequests,
  };
}
