import {defineConfig} from "vitest/config"

// Версия сборки попадает в приложение и в имя кеша service worker.
const version = process.env.GYM_VERSION || '30.0.0'
const build = process.env.GYM_BUILD || new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12)

export default defineConfig({
  define: {__VERSION__: JSON.stringify(version), __BUILD__: JSON.stringify(build)},
  server: {port: 5180, proxy: {'/api': 'http://127.0.0.1:18444'}},
  build: {
    target: 'es2022',
    rollupOptions: {output: {manualChunks: {react: ['react', 'react-dom']}}},
  },
  test: {environment: 'node', include: ['src/**/*.test.ts']},
})
