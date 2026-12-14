/// <reference types="vitest/config" />
import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    // Installable app: manifest plus a service worker that caches the app shell.
    // Demo data lives in localStorage, so the whole app works offline once loaded.
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false,
      includeAssets: ['favicon.ico', 'favicon.png', 'icons/apple-touch-icon.png'],
      manifest: {
        id: '/',
        name: 'Diversified Project Hub',
        short_name: 'Project Hub',
        description: 'Issues, punch lists, people scheduling, documents and shipping for Diversified AV projects.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'any',
        theme_color: '#141A55',
        background_color: '#0F1230',
        categories: ['business', 'productivity'],
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
          { name: 'New issue', short_name: 'New issue', url: '/home?new=issue', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
          { name: 'My work', short_name: 'My work', url: '/home', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,mjs,css,html,svg,png,woff2,xlsx}'],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        navigateFallback: '/index.html',
        // Vercel Web Analytics endpoints must reach the network, never the app shell
        navigateFallbackDenylist: [/^\/_vercel\//],
        cleanupOutdatedCaches: true,
        // A new deploy takes over open tabs at once, instead of waiting until every tab is closed
        skipWaiting: true,
        clientsClaim: true,
      },
    }),
  ],
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, './src') },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    css: false,
  },
})
