// Снимки всех экранов на заданных размерах. Запуск: SHOTS=<каталог> [SIZES=390x844,1440x900] npx playwright test --project=shots
import {test} from '@playwright/test'
import {seedDiary} from './data'
import {freezeClock, ORIGIN} from './fixtures'
import {FakeServer} from './server'

const out = process.env.SHOTS || 'e2e-results/shots'
const sizes = (process.env.SIZES || '390x844,1440x900').split(',').map(size => size.split('x').map(Number) as [number, number])
const only = process.env.ONLY?.split(',')
const routes: [string, string][] = [
  ['today', '/'], ['plans', '/plans'], ['plan-editor', '/plans/base'], ['library', '/library'], ['progress', '/progress'],
  ['exercise', '/exercise/Barbell_Bench_Press_-_Medium_Grip'], ['history', '/history'], ['calendar', '/history?view=calendar'], ['workout', '/workout/w0-0'],
  ['summary', '/workout/w0-0?done=1'], ['insights', '/insights'], ['muscles', '/muscles'], ['body', '/body'], ['photos', '/photos'], ['nutrition', '/nutrition'],
  ['profile', '/profile'], ['settings', '/settings'], ['backup', '/backup'],
]

for (const [width, height] of sizes) for (const theme of (process.env.THEMES || 'light').split(',')) {
  test(`снимки ${width}x${height} ${theme}`, async ({browser}) => {
    test.setTimeout(240_000)
    const context = await browser.newContext({viewport: {width, height}, deviceScaleFactor: width < 700 ? 2 : 1, locale: 'ru-RU', timezoneId: 'Europe/Kyiv', colorScheme: theme as 'light' | 'dark', hasTouch: width < 700, serviceWorkers: 'block', baseURL: ORIGIN})
    const server = new FakeServer()
    await freezeClock(context); await server.attach(context)
    const user = await server.login(context, 'alex@example.com', ORIGIN)
    seedDiary(server, user.id)
    const page = await context.newPage()
    const problems: string[] = []
    page.on('pageerror', error => problems.push('pageerror: ' + String(error).slice(0, 300)))
    page.on('console', message => { if (message.type() === 'error') problems.push('console: ' + message.text().slice(0, 300)) })
    await page.goto('/'); await page.locator('.sync[data-state=synced]').first().waitFor({state: 'attached'}); await page.locator('html[data-sync=synced]').waitFor({state: 'attached'})
    const tag = `${width}x${height}${theme === 'dark' ? '-dark' : ''}`
    for (const [name, path] of routes) {
      if (only && !only.includes(name)) continue
      await page.evaluate(target => { location.hash = target }, path)
      await page.waitForTimeout(name === 'muscles' ? 2500 : 700)
      await page.screenshot({path: `${out}/${name}-${tag}.png`, fullPage: !!process.env.FULL})
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      if (overflow > 1) problems.push(`${name}: горизонтальная прокрутка ${overflow}px`)
      if (await page.getByText('Что-то сломалось').count()) problems.push(`${name}: экран упал`)
    }
    if (!only || only.includes('live')) {
      await page.evaluate(() => { location.hash = '/' }); await page.waitForTimeout(500)
      await page.getByRole('button', {name: /Начать тренировку/}).first().click(); await page.waitForTimeout(600)
      await page.screenshot({path: `${out}/live-${tag}.png`})
      await page.getByRole('button', {name: 'Записать подход'}).click(); await page.waitForTimeout(600)
      await page.screenshot({path: `${out}/live-rest-${tag}.png`})
    }
    await context.close()
    if (!only || only.includes('auth')) {
      // Экран входа — отдельный гость без сессии.
      const guest = await browser.newContext({viewport: {width, height}, deviceScaleFactor: width < 700 ? 2 : 1, locale: 'ru-RU', colorScheme: theme as 'light' | 'dark', baseURL: ORIGIN, serviceWorkers: 'block'})
      await new FakeServer().attach(guest)
      const door = await guest.newPage()
      await door.goto('/'); await door.locator('.auth').waitFor(); await door.waitForTimeout(500)
      await door.screenshot({path: `${out}/auth-${tag}.png`})
      await guest.close()
    }
    if (problems.length) console.log(`\n[${tag}]\n` + [...new Set(problems)].join('\n'))
  })
}
