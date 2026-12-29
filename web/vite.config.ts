import {defineConfig} from "vitest/config"
import {readFileSync, readdirSync} from "node:fs"

// Версия сборки попадает в приложение и в имя кеша service worker.
const version = process.env.GYM_VERSION || '30.0.0'
const build = process.env.GYM_BUILD || new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12)

// Service worker: в шаблон подставляются версия и точный список файлов оболочки этой сборки.
// Трёхмерная модель и её движок в оболочку не входят — они догружаются при первом открытии карты мышц.
const serviceWorker = () => ({
  name: 'gym-service-worker', apply: 'build' as const,
  generateBundle(_: unknown, bundle: Record<string, {fileName: string}>) {
    const assets = Object.values(bundle).map(item => item.fileName).filter(name => /\.(js|css|woff2)$/.test(name) && !/three|MuscleModel/.test(name)).map(name => '/' + name)
    const statics = readdirSync('public').filter(name => /\.(svg|png|webmanifest|js)$/.test(name)).map(name => '/' + name)
    const source = readFileSync('sw.template.js', 'utf8').replace('__SW_VERSION__', version + '-' + build).replace('__SW_FILES__', JSON.stringify(['/', ...assets, ...statics].sort()))
    ;(this as unknown as {emitFile(file: {type: 'asset'; fileName: string; source: string}): void}).emitFile({type: 'asset', fileName: 'sw.js', source})
  },
})

export default defineConfig({
  plugins: [serviceWorker()],
  define: {__VERSION__: JSON.stringify(version), __BUILD__: JSON.stringify(build)},
  server: {port: 5180, proxy: {'/api': 'http://127.0.0.1:18444'}},
  build: {
    target: 'es2022',
    rollupOptions: {output: {manualChunks(id) {
      if (id.includes('catalog.json')) return 'catalog'
      if (id.includes('node_modules/react') || id.includes('node_modules/scheduler')) return 'react'
      if (id.includes('node_modules/three')) return 'three'
    }}},
  },
  test: {environment: 'node', include: ['src/**/*.test.ts']},
})
