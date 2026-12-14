import fs from 'node:fs'
import path from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

/**
 * Dev only: serve the pack named by TOEIC_PACK (default ../dev-pack.zip, which
 * .gitignore keeps out of the repo) at /__dev/pack.zip, so the app
 * can be exercised without a file picker. The pack holds the book's content and
 * must never be bundled or deployed, which is why it is not under public/.
 */
function devPack(): Plugin {
  return {
    name: 'dev-pack',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__dev/pack.zip', (_req, res) => {
        const p = process.env.TOEIC_PACK ?? path.resolve(import.meta.dirname, '../dev-pack.zip')
        if (!p || !fs.existsSync(p)) { res.statusCode = 404; res.end('set TOEIC_PACK'); return }
        res.setHeader('Content-Type', 'application/zip')
        res.setHeader('Content-Length', String(fs.statSync(p).size))
        fs.createReadStream(p).pipe(res)
      })
    },
  }
}

export default defineConfig({
  base: process.env.BASE ?? '/',
  plugins: [
    react(),
    devPack(),
    VitePWA({
      registerType: 'prompt', // src/lib/update.ts decides when to reload
      injectRegister: false,
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'TOEIC トレーナー',
        short_name: 'TOEIC',
        lang: 'ja',
        display: 'standalone',
        start_url: '.',
        scope: '.',
        background_color: '#f4f5f9',
        theme_color: '#f4f5f9',
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'],
        navigateFallbackDenylist: [/^\/__dev/],
      },
    }),
  ],
  test: {
    environment: 'node',
  },
} as Parameters<typeof defineConfig>[0])
