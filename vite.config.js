import { readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// An open page reads this to say what the version on the server adds.
const newsFile = { name: 'news', generateBundle() { this.emitFile({ type: 'asset', fileName: 'news.json', source: readFileSync('src/news.json') }) } }

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    newsFile,
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false, // src/lib/newVersion.js does it
      workbox: { skipWaiting: true, clientsClaim: true, importScripts: ['/push.js'], globIgnores: ['**/pdf*'], globPatterns: ['**/*.{js,css,html,svg,png,woff2}'] },
      manifest: {
        name: 'Planner',
        short_name: 'Planner',
        description: 'Tasks, deadlines, ideas, diary and money in one place',
        start_url: '/',
        display: 'standalone',
        background_color: '#ffffff',
        theme_color: '#ffc928',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  test: { include: ['tests/**/*.test.js'] },
})
