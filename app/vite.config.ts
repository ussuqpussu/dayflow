/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// На GitHub Pages сайт живёт в подпапке репозитория: BASE_PATH=/dayflow/
const base = process.env.BASE_PATH ?? '/'

// Версия для экрана «О приложении»: номер из package.json и дата сборки.
import pkg from './package.json' with { type: 'json' }
const version = `${pkg.version} от ${new Date().toISOString().slice(0, 10)}`

// Сборка для Windows 7 (Electron 22) задаёт VITE_TARGET=chrome108, чтобы код работал на старом движке.
const target = process.env.VITE_TARGET

export default defineConfig({
  build: target ? { target, cssTarget: target } : {},
  base,
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false,
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      includeAssets: ['icon.svg', 'apple-touch-icon-v3.png'],
      manifest: {
        id: base,
        name: 'DayFlow — ежедневник',
        short_name: 'DayFlow',
        description: 'Задачи, календарь и напоминания. Работает без интернета.',
        lang: 'ru',
        start_url: base,
        scope: base,
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#000000',
        theme_color: '#000000',
        categories: ['productivity'],
        icons: [
          { src: 'icon-192-v3.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512-v3.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512-v3.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      injectManifest: { globPatterns: ['**/*.{js,css,html,png,svg,webmanifest}'] },
    }),
  ],
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
})
