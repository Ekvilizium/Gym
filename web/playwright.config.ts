import {defineConfig, devices} from '@playwright/test'

// Сквозные тесты идут против собранного приложения (vite preview) и тестового сервера в памяти.
export default defineConfig({
  testDir: 'e2e',
  timeout: 45_000,
  expect: {timeout: 7_000},
  fullyParallel: true,
  workers: 3,
  retries: 0,
  reporter: [['list']],
  outputDir: 'e2e-results',
  use: {baseURL: 'http://localhost:4174', locale: 'ru-RU', timezoneId: 'Europe/Kyiv', serviceWorkers: 'block', trace: 'retain-on-failure'},
  webServer: {command: 'npx vite preview --port 4174 --strictPort', url: 'http://localhost:4174', reuseExistingServer: true, timeout: 30_000},
  projects: [
    {name: 'chromium-phone', testIgnore: /(pwa|shots)\.spec\.ts/, use: {...devices['Pixel 7']}},
    {name: 'webkit-phone', testIgnore: /(pwa|shots)\.spec\.ts/, use: {...devices['iPhone 14']}},
    {name: 'chromium-desktop', testIgnore: /(pwa|shots)\.spec\.ts/, use: {viewport: {width: 1440, height: 900}}, grep: /@desktop|@smoke/},
    {name: 'shots', testMatch: /shots\.spec\.ts/},
    // Service worker проверяется отдельно: остальным тестам он мешал бы перехватывать /api.
    {name: 'pwa', testMatch: /pwa\.spec\.ts/, use: {...devices['Pixel 7'], serviceWorkers: 'allow'}},
  ],
})
