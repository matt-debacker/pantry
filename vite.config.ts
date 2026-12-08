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
      includeAssets: ['favicon.svg'],
      workbox: {
        // Precache the barcode reader's .wasm too, so scanning works offline
        // once the app is installed (iPhone Safari always uses this reader).
        globPatterns: ['**/*.{js,css,html,wasm}'],
      },
      manifest: {
        name: 'Pantry',
        short_name: 'Pantry',
        description: 'Shared household pantry, fridge and freezer tracker',
        theme_color: '#2f6b3a',
        background_color: '#ffffff',
        display: 'standalone',
        start_url: '/',
        icons: [{ src: 'favicon.svg', sizes: 'any', type: 'image/svg+xml' }],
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
