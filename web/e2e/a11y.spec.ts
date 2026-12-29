// Доступность: автоматическая проверка WCAG 2.1 A/AA на каждом экране в светлой и тёмной теме,
// работа с клавиатуры, уменьшенное движение и увеличенный текст.
import AxeBuilder from '@axe-core/playwright'
import type {Page} from '@playwright/test'
import {seedDiary} from './data'
import {expect, test} from './fixtures'
import {open} from './helpers-account'
import type {FakeServer} from './server'

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']
const THEMES = [['светлая', 'light'], ['тёмная', 'dark']] as const

/** Экран отрисован: нет заглушек загрузки, шрифты готовы. */
const settled = async (page: Page) => {
  // Заглушка ленивого экрана появляется в кадре после смены адреса — даём ей показаться, затем ждём, пока уйдёт.
  await page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
  await expect(page.locator('[aria-busy=true], .skeleton')).toHaveCount(0)
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
}
/** Полная проверка страницы. Возвращает нарушения в читаемом виде; пустой список — всё в порядке. */
async function violations(page: Page) {
  await settled(page)
  const result = await new AxeBuilder({page}).withTags(TAGS).analyze()
  return result.violations.flatMap(violation => violation.nodes.map(node =>
    `${violation.id} (${violation.impact}): ${node.target.join(' ')}\n    ${node.html.slice(0, 160)}\n    ${(node.failureSummary || '').split('\n').slice(1, 3).join(' ').trim().slice(0, 260)}`))
}
const withTheme = (theme: string) => (server: FakeServer, account: string) => {
  seedDiary(server, account)
  server.put(account, 'pref', 'appearance', {theme})
  server.put(account, 'photo', 'p1', {date: '2026-12-01', mediaId: '3f2b8c1e-5a4d-4c6b-9e7f-0a1b2c3d4e5f', note: 'спереди'})   // файла нет — видна заглушка
}

type State = [name: string, prepare: (page: Page) => Promise<void>]
const route = (path: string): State => [path, async page => { await open(page, path) }]
const startWorkout = async (page: Page) => {
  await page.getByRole('region', {name: 'Тренировка дня'}).getByRole('button', {name: 'Начать тренировку'}).click()
  await expect(page.getByRole('button', {name: 'Записать подход'})).toBeVisible()
}
const STATES: State[] = [
  route('/'), route('/plans'), route('/plans/base'), route('/library'), route('/progress'),
  route('/exercise/Barbell_Bench_Press_-_Medium_Grip'), route('/history'), route('/history?view=calendar'), route('/workout/w0-0'),
  route('/insights'), route('/muscles'), route('/body'), route('/photos'), route('/nutrition'), route('/profile'), route('/settings'), route('/backup'),
  ['режим тренировки', startWorkout],
  ['режим тренировки: отдых после подхода', async page => {
    await startWorkout(page)
    await page.getByRole('button', {name: 'Записать подход'}).click()
    await expect(page.locator('.rest')).toBeVisible()
  }],
  ['отчёт об обновлении, все пункты раскрыты', async page => {
    await open(page, '/settings')
    await page.getByRole('button', {name: /Отчёт об обновлении/}).click()
    const sheet = page.getByRole('dialog', {name: 'Отчёт об обновлении'})
    await expect(sheet).toBeVisible()
    const closed = sheet.locator('.report-list button[aria-expanded="false"]')
    while (await closed.count()) await closed.first().click()
    await expect(sheet.locator('.report-list button[aria-expanded="true"]')).toHaveCount(15)
  }],
  ['открытый лист (новый замер)', async page => {
    await open(page, '/body')
    await page.getByRole('button', {name: 'Замер', exact: true}).click()
    await expect(page.getByRole('dialog', {name: 'Новый замер'})).toBeVisible()
  }],
  ['цифровая клавиатура', async page => {
    await open(page, '/body')
    await page.getByRole('button', {name: 'Замер', exact: true}).click()
    await page.getByRole('dialog', {name: 'Новый замер'}).getByRole('button', {name: /^Вес/}).click()
    await expect(page.getByRole('dialog', {name: 'Вес', exact: true})).toBeVisible()
  }],
  ['подтверждение (удалить аккаунт)', async page => {
    await open(page, '/profile')
    await settled(page)   // список устройств догрузился — раскладка больше не сдвигается
    await page.getByRole('button', {name: 'Удалить аккаунт'}).click()
    await expect(page.getByRole('dialog', {name: 'Удалить аккаунт?'})).toBeVisible()
  }],
  ['уведомление с отменой', async page => {
    await open(page, '/nutrition')
    await page.getByRole('button', {name: 'Удалить: Овсянка с бананом'}).click()
    await expect(page.getByRole('button', {name: 'Вернуть'})).toBeVisible()
  }],
]

for (const [title, theme] of THEMES) test.describe(`axe, ${title} тема`, () => {
  test.beforeEach(async ({page}) => { await page.emulateMedia({reducedMotion: 'reduce', colorScheme: theme}) })

  for (const [name, prepare] of STATES) test(`${name} — без нарушений WCAG 2.1 AA`, async ({page, signedIn}) => {
    await signedIn(withTheme(theme))
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    await prepare(page)
    expect(await violations(page)).toEqual([])
  })

  test('экран входа — без нарушений WCAG 2.1 AA', async ({page, server}) => {
    expect(server.sessions.size).toBe(0)
    await page.goto('/')
    await expect(page.locator('[data-test=google]')).toBeVisible()
    expect(await violations(page)).toEqual([])
  })

  test('пустой дневник нового пользователя — без нарушений WCAG 2.1 AA', async ({page, signedIn}) => {
    await signedIn((server, account) => { server.put(account, 'pref', 'appearance', {theme}) })
    const found: string[] = []
    for (const path of ['/', '/plans', '/progress', '/history', '/body', '/photos', '/nutrition', '/backup']) {
      await open(page, path)
      found.push(...(await violations(page)).map(item => `${path}: ${item}`))
    }
    expect(found).toEqual([])
  })
})

test.describe('клавиатура', () => {
  test('Tab доходит до главного действия на «Сегодня», Enter начинает тренировку', async ({page, signedIn, browserName}) => {
    await signedIn(seedDiary)
    const main = page.getByRole('region', {name: 'Тренировка дня'}).getByRole('button', {name: 'Начать тренировку'})
    await expect(main).toBeVisible()
    // В Safari Tab по умолчанию обходит только поля ввода; все элементы — по Option+Tab.
    const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab'
    const seen: string[] = []
    let reached = false
    for (let i = 0; i < 40 && !reached; i++) {
      await page.keyboard.press(tab)
      seen.push(await page.evaluate(() => { const node = document.activeElement as HTMLElement | null; return node ? (node.getAttribute('aria-label') || node.innerText || node.tagName).trim().slice(0, 40) : '' }))
      reached = await main.evaluate(node => node === document.activeElement)
    }
    expect(reached, 'порядок обхода: ' + seen.join(' → ')).toBe(true)
    // Фокус виден.
    const outline = await main.evaluate(node => { const style = getComputedStyle(node); return {style: style.outlineStyle, width: parseFloat(style.outlineWidth)} })
    expect(outline.style).not.toBe('none')
    expect(outline.width).toBeGreaterThanOrEqual(2)
    await page.keyboard.press('Enter')
    await expect(page.getByRole('button', {name: 'Записать подход'})).toBeVisible()
  })

  test('лист удерживает фокус, Escape закрывает его и возвращает фокус на кнопку', async ({page, signedIn, browserName}) => {
    await signedIn(seedDiary)
    await open(page, '/nutrition')
    const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab'
    const opener = page.getByRole('button', {name: 'Цели'})
    await opener.focus()
    await page.keyboard.press('Enter')
    const sheet = page.getByRole('dialog', {name: 'Цели на день'})
    await expect(sheet).toBeVisible()
    const inside = () => sheet.evaluate(node => node.contains(document.activeElement))
    expect(await inside()).toBe(true)                                     // фокус сразу в листе
    const stops = await sheet.locator('button:not([disabled]), input, select, textarea, [href]').count()
    const visited = new Set<string>()
    for (let i = 0; i < stops * 2 + 2; i++) {
      await page.keyboard.press(tab)
      expect(await inside(), `шаг ${i + 1}: фокус ушёл из листа`).toBe(true)
      visited.add(await page.evaluate(() => (document.activeElement as HTMLElement).innerText || (document.activeElement as HTMLElement).getAttribute('aria-label') || ''))
    }
    expect(visited.size).toBe(stops)                                      // обошли все элементы листа по кругу
    for (let i = 0; i < 3; i++) { await page.keyboard.press('Shift+' + tab); expect(await inside()).toBe(true) }
    await page.keyboard.press('Escape')
    await expect(sheet).toHaveCount(0)
    expect(await opener.evaluate(node => node === document.activeElement)).toBe(true)
  })

  test('цифровая клавиатура работает с клавиатуры: цифры, запятая, стирание, Enter', async ({page, server, signedIn}) => {
    const user = await signedIn(seedDiary)
    await open(page, '/profile')
    const field = page.getByRole('button', {name: /^Рост/})
    await field.focus()
    await page.keyboard.press('Enter')
    const pad = page.getByRole('dialog', {name: 'Рост', exact: true})
    await expect(pad).toBeVisible()
    await page.keyboard.type('1799')
    await page.keyboard.press('Backspace')
    await page.keyboard.type(',5')
    await expect(pad.locator('.pad-display')).toContainText('179,5')
    await page.keyboard.press('Enter')
    await expect(pad).toHaveCount(0)
    await expect(field).toContainText('179,5')
    expect(await field.evaluate(node => node === document.activeElement)).toBe(true)   // фокус вернулся на поле
    await expect.poll(() => (server.get(user.id, 'pref', 'profile')?.data as {height?: number})?.height).toBe(179.5)
    // Escape закрывает клавиатуру без изменения значения.
    await page.keyboard.press('Enter')
    await expect(pad).toBeVisible()
    await page.keyboard.type('150')
    await page.keyboard.press('Escape')
    await expect(pad).toHaveCount(0)
    await expect(field).toContainText('179,5')
  })

  test('вложенные листы: Escape закрывает только верхний', async ({page, signedIn}) => {
    await signedIn(seedDiary)
    await open(page, '/body')
    await page.getByRole('button', {name: 'Замер', exact: true}).click()
    const sheet = page.getByRole('dialog', {name: 'Новый замер'})
    await sheet.getByRole('button', {name: /^Вес/}).click()
    await expect(page.getByRole('dialog', {name: 'Вес', exact: true})).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', {name: 'Вес', exact: true})).toHaveCount(0)
    await expect(sheet).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(sheet).toHaveCount(0)
  })
})

test.describe('движение и масштаб текста', () => {
  test('«уменьшение движения» отключает анимации листа', async ({page, signedIn}) => {
    await signedIn(seedDiary)
    await open(page, '/nutrition')
    const durations = async () => {
      await page.getByRole('button', {name: 'Цели'}).click()
      const sheet = page.getByRole('dialog', {name: 'Цели на день'})
      await expect(sheet).toBeVisible()
      const ms = (value: string) => Math.max(...value.split(',').map(part => parseFloat(part) * (part.trim().endsWith('ms') ? 1 : 1000)))
      const result = await page.evaluate(() => { const style = (selector: string) => getComputedStyle(document.querySelector(selector)!); return {
        sheet: style('.sheet').animationDuration, scrim: style('.scrim').animationDuration, button: style('.sheet .btn').transitionDuration} })
      await sheet.getByRole('button', {name: 'Закрыть'}).click()
      await expect(sheet).toHaveCount(0)
      return {sheet: ms(result.sheet), scrim: ms(result.scrim), button: ms(result.button)}
    }
    const normal = await durations()
    expect(normal.sheet).toBeGreaterThan(100)                              // обычно лист выезжает
    await page.emulateMedia({reducedMotion: 'reduce'})
    const reduced = await durations()
    expect(reduced.sheet).toBeLessThanOrEqual(1)
    expect(reduced.scrim).toBeLessThanOrEqual(1)
    expect(reduced.button).toBeLessThanOrEqual(1)
  })

  test('текст 200%: главные действия на «Сегодня» и в тренировке остаются на экране', async ({page, signedIn}) => {
    await signedIn(seedDiary)
    // Размеры в приложении заданы в px, поэтому `font-size:200%` на html сам по себе ничего не меняет; настоящий
    // «масштаб текста» мобильного браузера — text-size-adjust (его понимает Chromium; настольная сборка WebKit — нет).
    await page.addStyleTag({content: 'html{font-size:200%!important;-webkit-text-size-adjust:200%!important;text-size-adjust:200%!important}'})
    const reachable = async (name: string | RegExp, scope = page.locator('body')) => {
      const button = scope.getByRole('button', {name}).first()
      await expect(button).toBeVisible()
      // Повторяем до устойчивого результата: сразу после перехода экран ещё доверстывается (шрифты, появление блока).
      await expect(async () => {
      await button.evaluate(node => node.scrollIntoView({block: 'center'}))   // как прокрутил бы человек: мимо закреплённой панели
      await expect(button).toBeInViewport()
      const box = (await button.boundingBox())!
      const viewport = page.viewportSize()!
      expect(box.x).toBeGreaterThanOrEqual(-0.5)                           // целиком на экране, не обрезана (допуск — доли пикселя)
      expect(box.y).toBeGreaterThanOrEqual(-0.5)
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 0.5)
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 0.5)
      }).toPass({timeout: 5000})
      const box = (await button.boundingBox())!
      expect(box.height).toBeGreaterThanOrEqual(44)
      // Кнопку ничто не перекрывает: в её центре находится она сама.
      expect(await button.evaluate(node => { const r = node.getBoundingClientRect(); const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!top && node.contains(top) })).toBe(true)
      return button
    }
    const noSideScroll = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1)
    await noSideScroll()
    const start = await reachable('Начать тренировку', page.getByRole('region', {name: 'Тренировка дня'}))
    await start.click()
    await expect(page.getByRole('heading', {name: 'Жим штанги лёжа'})).toBeVisible()
    await noSideScroll()
    await reachable('Свернуть тренировку')                                 // до записи: потом её на несколько секунд закрывает уведомление «Подход записан»
    await (await reachable('Записать подход')).click()
    await expect(page.getByText('1 из 14 подходов')).toBeVisible()
    await reachable('Записать подход')
    await reachable(/Вес: плюс/)
  })
})
