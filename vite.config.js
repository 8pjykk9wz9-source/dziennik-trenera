import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import pkg from './package.json' with { type: 'json' }

export default defineConfig({
  // Druga strona: widok podopiecznego pod /p/.
  build: { rollupOptions: { input: { main: 'index.html', podopieczny: 'p/index.html' } } },
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [
    VitePWA({
      registerType: 'prompt',
      // Adresy podopiecznego mają własną stronę, nie stronę trenera.
      workbox: { navigateFallbackDenylist: [/^\/p(\/|$)/] },
      includeAssets: ['apple-touch-icon.png'],
      manifest: {
        name: 'Dziennik trenera',
        short_name: 'Dziennik',
        lang: 'pl',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#000000',
        theme_color: '#000000',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
    // Strona podopiecznego bez manifestu: inaczej ikona na ekranie otwierałaby stronę trenera bez klucza.
    { name: 'bez-manifestu', enforce: 'post', generateBundle: { order: 'post', handler(_, bundle) {
      const p = bundle['p/index.html']
      if (p && p.type === 'asset') p.source = String(p.source).replace(/<link rel="manifest"[^>]*>/, '')
    } } },
  ],
})
