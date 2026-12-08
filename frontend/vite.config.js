import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.js',
      registerType: 'autoUpdate',
      injectRegister: 'script',
      includeAssets: ['nde.png'],
      // Manifest served dynamically from /api/branding/manifest (company logo + names)
      manifest: false,
      injectManifest: {
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        clientsClaim: true,
        skipWaiting: true,
        cleanupOutdatedCaches: true,
        // Do NOT add runtimeCaching for /api/* — NetworkOnly throws noisy
        // "no-response" errors when the backend is unreachable. API calls go
        // straight to the network; axios + OfflineContext handle offline UX.
        runtimeCaching: [
          ...(mode === 'development'
            ? [{
                urlPattern: ({ request, url }) =>
                  !url.pathname.startsWith('/api/') &&
                  (request.destination === 'script' ||
                    request.destination === 'style' ||
                    request.destination === 'manifest' ||
                    request.destination === 'image' ||
                    url.pathname.endsWith('.webmanifest')),
                // NetworkFirst in dev: online loads always pick up latest code; offline falls back to cache.
                handler: 'NetworkFirst',
                options: {
                  cacheName: 'vite-dev-assets-v3',
                  networkTimeoutSeconds: 3,
                  expiration: { maxEntries: 500, maxAgeSeconds: 60 * 60 * 24 },
                  cacheableResponse: { statuses: [0, 200] },
                },
              }]
            : []),
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts-stylesheets',
              expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 },
            },
          },
          {
            urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts-webfonts',
              expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365 },
            },
          },
        ],
      },
      devOptions: {
        enabled: mode === 'development',
        type: 'module',
        navigateFallback: 'index.html',
        suppressWarnings: true,
        // Default allowlist is only [/^\/$/] — breaks /dashboard offline reload
        navigateFallbackAllowlist: [/^\/(?!api(?:\/|$)).*/],
      },
    }),
  ],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:5000',
        changeOrigin: true,
      },
    },
  },
  preview: {
    port: 4173,
    proxy: {
      '/api': {
        target: 'http://localhost:5000',
        changeOrigin: true,
      },
    },
  },
}))
