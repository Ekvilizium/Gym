import {defineConfig, devices} from '@playwright/test'

// Сквозные тесты идут против собранного приложения (vite preview) и тестового сервера в памяти.
// E2E_PORT / E2E_DIST позволяют нескольким прогонам идти одновременно на разных сборках.
const port = Number(process.env.E2E_PORT) || 4174
const dist = process.env.E2E_DIST || 'dist'
export default defineConfig({
  testDir: 'e2e',
  timeout: 45_000,
  expect: {timeout: 7_000},
  fullyParallel: true,
  workers: 3,
  retries: 0,
  reporter: [['list']],
  outputDir: process.env.E2E_OUT || 'e2e-results',
  use: {baseURL: `http://localhost:${port}`, locale: 'ru-RU', timezoneId: 'Europe/Kyiv', serviceWorkers: 'block', trace: 'retain-on-failure'},
  webServer: {command: `npx vite preview --port ${port} --strictPort --outDir ${dist}`, url: `http://localhost:${port}`, reuseExistingServer: true, timeout: 30_000},
  projects: [
    {name: 'chromium-phone', testIgnore: /(pwa|shots|stage)\.spec\.ts/, use: {...devices['Pixel 7']}},
    {name: 'webkit-phone', testIgnore: /(pwa|shots|stage)\.spec\.ts/, use: {...devices['iPhone 14']}},
    {name: 'chromium-desktop', testIgnore: /(pwa|shots|stage)\.spec\.ts/, use: {viewport: {width: 1440, height: 900}}, grep: /@desktop|@smoke/},
    {name: 'shots', testMatch: /shots\.spec\.ts/},
    {name: 'shots-webkit', testMatch: /shots\.spec\.ts/, use: {browserName: 'webkit'}},
    // Service worker проверяется отдельно: остальным тестам он мешал бы перехватывать /api.
    {name: 'pwa', testMatch: /pwa\.spec\.ts/, use: {...devices['Pixel 7'], serviceWorkers: 'allow'}},
    // Настоящий стек на серверном стенде (через SSH-туннель). Без STAGE_URL проект пуст.
    ...(process.env.STAGE_URL ? [{name: 'stage', testMatch: /stage\.spec\.ts/, use: {...devices['Pixel 7'], baseURL: process.env.STAGE_URL, serviceWorkers: 'allow' as const}}] : []),
  ],
})
