/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      workbox: {
        // Precache the barcode reader's .wasm too, so scanning works offline once
        // the app is installed (iPhone Safari always uses this reader), and the
        // Fraunces heading font.
        globPatterns: ['**/*.{js,css,html,wasm,woff2}'],
        // Shows the daily expiry digest's push notifications.
        importScripts: ['push-sw.js'],
      },
      manifest: {
        name: 'Shelf To Table',
        short_name: 'Shelf To Table',
        description: 'Shared household pantry, fridge and freezer tracker',
        theme_color: '#2f6b3a',
        background_color: '#fbf7f0',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'favicon.svg', sizes: 'any', type: 'image/svg+xml' },
        ],
      },
    }),
  ],
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['test/**/*.test.{ts,tsx}'],
    setupFiles: ['./test/setup.ts'],
    css: true,
  },
})
