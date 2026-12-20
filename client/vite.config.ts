import { defineConfig } from 'vite';
import { thirdPartyNotices } from './vite/thirdPartyNotices';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { fontAssets } from './vite/fontAssets';
import { appRelease } from './vite/appRelease';
import { CURRENT_CONTRACT } from '../shared/compatibility';
import { siteMetadata } from './vite/siteMetadata';
import { dependencies } from './package.json';

export default defineConfig(({ command }) => {
  const release = appRelease(command === 'serve' ? 'development' : 'production');
  return {
    // Different Vite servers can generate different URLs for the same ProseMirror runtime.
    cacheDir: process.env.E2E_CLIENT_PORT
      ? `node_modules/.vite-e2e-${Number(process.env.E2E_CLIENT_PORT)}`
      : 'node_modules/.vite',
    optimizeDeps: {
      // Pre-bundle the lazy editor as one group so every plugin shares the same key registry.
      include: [
        ...Object.keys(dependencies).filter(name => name.startsWith('@tiptap/') && name !== '@tiptap/pm'),
        '@tiptap/pm/state',
        'y-prosemirror',
      ],
    },
    define: {
      __APP_RELEASE__: JSON.stringify(release),
      __COLLABORATION_CONTRACT__: JSON.stringify(CURRENT_CONTRACT),
    },
    plugins: [
      react(),
      thirdPartyNotices(),
      fontAssets(),
      siteMetadata(process.env.SITE_URL, release),
      VitePWA({
        registerType: 'prompt',
        injectRegister: false,
        includeAssets: [
          'favicon.png',
          'logo.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
        ],
        manifest: {
          name: 'SyncWrite',
          short_name: 'SyncWrite',
          description: 'SyncWrite — Soạn thảo văn bản cộng tác thời gian thực, hỗ trợ làm việc offline.',
          lang: 'vi',
          theme_color: '#fafaf9',
          background_color: '#f4f4f2',
          display: 'standalone',
          start_url: '/',
          icons: [
            {
              src: 'pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
            },
            {
              src: 'pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
            },
            {
              src: 'pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: false,
          navigateFallback: 'index.html',
          navigateFallbackDenylist: [/^\/(?:api|ai-api|collaboration|healthz)(?:\/|$)/],
          // Document and user query parameters share the same offline app shell.
          ignoreURLParametersMatching: [/.*/],
        },
      }),
    ],
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            // Keep the home page's React runtime independent of the lazy editor chunks.
            if (/\/node_modules\/(react|react-dom|scheduler|use-sync-external-store)\//.test(id)) return 'react-vendor';
            if (id.includes('/@tiptap/') || id.includes('/prosemirror-')) return 'tiptap-vendor';
            if (
              id.includes('/@hocuspocus/') ||
              id.includes('/lib0/') ||
              id.includes('/y-protocols/') ||
              id.includes('/yjs/')
            )
              return 'collaboration-vendor';
            return undefined;
          },
        },
      },
    },
    server: {
      host: '127.0.0.1',
      port: 5173,
      proxy: {
        '/ai-api': {
          target: 'http://127.0.0.1:8001',
          changeOrigin: false,
          rewrite: path => path.replace(/^\/ai-api/, ''),
        },
        '/collaboration': {
          target: `ws://127.0.0.1:${process.env.CRDT_PORT || 1234}`,
          ws: true,
          changeOrigin: false,
        },
        '/api': {
          target: `http://127.0.0.1:${process.env.CRDT_PORT || 1234}`,
          changeOrigin: true,
        },
      },
    },
  };
});
