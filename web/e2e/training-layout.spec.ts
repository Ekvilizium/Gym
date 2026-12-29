// Раскладка тренировочных экранов: широкий экран (рейка, колонки) и самый узкий телефон 320×568.
import type {Page} from '@playwright/test'
import {seedDiary} from './data'
import {expect, test} from './fixtures'
import {expectInViewport, expectNoSideScroll, logSet, openPath, openTab, startToday} from './helpers-training'

/** Элементы, вылезающие за правый или левый край окна (кроме тех, что лежат в прокручиваемой или обрезающей области). */
const outside = (page: Page) => page.evaluate(() => {
  const width = window.innerWidth, out: string[] = []
  const clipped = (node: Element) => {
    for (let parent = node.parentElement; parent; parent = parent.parentElement) {
      const style = getComputedStyle(parent)
      if (/(auto|scroll|hidden|clip)/.test(style.overflowX)) return true
    }
    return false
  }
  for (const node of document.querySelectorAll('body *')) {
    const box = node.getBoundingClientRect()
    if (!box.width || !box.height) continue
    const style = getComputedStyle(node)
    if (style.visibility === 'hidden' || style.display === 'none' || node.closest('.sr,.confetti,[aria-hidden="true"]')) continue
    if ((box.right > width + 1 || box.left < -1) && !clipped(node))
      out.push(`${node.tagName.toLowerCase()}.${String((node as HTMLElement).className).slice(0, 40)} «${(node.textContent || '').trim().slice(0, 30)}» ${Math.round(box.left)}…${Math.round(box.right)}`)
  }
  return out.slice(0, 8)
})
const check = async (page: Page, where: string) => {
  await expectNoSideScroll(page, where)
  expect(await outside(page), `${where}: элементы за краем экрана`).toEqual([])
}
const sideBySide = async (page: Page, left: import('@playwright/test').Locator, right: import('@playwright/test').Locator, what: string) => {
  const a = (await left.boundingBox())!, b = (await right.boundingBox())!
  expect(a, what).not.toBeNull(); expect(b, what).not.toBeNull()
  expect(b.x, `${what}: правая колонка начинается после левой`).toBeGreaterThanOrEqual(a.x + a.width - 1)
  expect(b.y, `${what}: колонки на одной высоте`).toBeLessThan(a.y + a.height)
  expect(a.y, `${what}: колонки на одной высоте`).toBeLessThan(b.y + b.height)
  expect(a.width, `${what}: левая колонка не узкая полоска`).toBeGreaterThan(300)
  expect(b.width, `${what}: правая колонка не узкая полоска`).toBeGreaterThan(280)
}

test.describe('широкий экран', () => {
  test.use({viewport: {width: 1440, height: 900}})

  test('боковая рейка ведёт по разделам, нижней панели нет @desktop', async ({page, signedIn}) => {
    await signedIn(seedDiary)
    const rail = page.locator('aside.rail')
    await expect(rail).toBeVisible()
    await expect(page.getByRole('navigation', {name: 'Основная навигация'})).toBeHidden()
    for (const [name, url, heading] of [['Программы', /#\/plans$/, 'Программы'], ['Прогресс', /#\/progress$/, 'Прогресс'], ['Сегодня', /\/(#\/?)?$/, /Привет, Алекс/]] as const) {
      await rail.getByRole('button', {name, exact: true}).click()
      await expect(page).toHaveURL(url)
      await expect(page.getByRole('heading', {level: 1, name: heading})).toBeVisible()
      await expect(rail.getByRole('button', {name, exact: true})).toHaveAttribute('aria-current', 'page')
      await expect(rail.locator('[aria-current=page]')).toHaveCount(1)
    }
    // Вложенные экраны подсвечивают свой раздел.
    await openPath(page, '/history')
    await expect(rail.getByRole('button', {name: 'Прогресс', exact: true})).toHaveAttribute('aria-current', 'page')
    await openPath(page, '/library')
    await expect(rail.getByRole('button', {name: 'Программы', exact: true})).toHaveAttribute('aria-current', 'page')
    // Кнопка тренировки в рейке.
    await rail.getByRole('button', {name: 'Тренировка', exact: true}).click()
    const chooser = page.getByRole('dialog', {name: 'Выбор тренировки'})
    await chooser.getByRole('button', {name: /^Начать/}).click()
    await expect(page.getByRole('button', {name: 'Записать подход'})).toBeVisible()
    await page.getByRole('button', {name: 'Свернуть тренировку'}).click()
    await expect(rail.getByRole('button', {name: 'Продолжить', exact: true})).toBeVisible()
  })

  test('программы и прогресс занимают ширину двумя колонками @desktop', async ({page, signedIn}) => {
    await signedIn(seedDiary)
    await openTab(page, 'Программы')
    await sideBySide(page, page.getByRole('region', {name: 'Мои программы'}), page.getByRole('region', {name: 'Готовые программы'}), 'Программы')
    await openTab(page, 'Прогресс')
    await sideBySide(page, page.getByRole('region', {name: 'По неделям'}), page.getByRole('region', {name: 'Активность'}), 'Прогресс')
    // Редактор: дни программы стоят рядом, а не листаются вкладками.
    await openPath(page, '/plans/base')
    await expect(page.getByRole('group', {name: 'День программы'})).toBeHidden()
    await sideBySide(page, page.getByRole('region', {name: 'День 1: Верх A'}), page.getByRole('region', {name: 'День 2: Ноги'}), 'Редактор программы')
    // История и журнал тренировки.
    await openPath(page, '/history?view=calendar')
    await sideBySide(page, page.getByRole('region', {name: 'Календарь'}), page.getByRole('region', {name: 'Выбранный день'}), 'Календарь')
    await openPath(page, '/workout/w0-0')
    await sideBySide(page, page.getByRole('region', {name: 'Жим штанги лёжа'}), page.getByRole('region', {name: 'Итоги тренировки'}), 'Журнал тренировки')
  })

  test('ни на одном тренировочном экране нет горизонтальной прокрутки @desktop', async ({page, signedIn}) => {
    await signedIn(seedDiary)
    await check(page, 'Сегодня')
    for (const [path, heading] of [['/plans', 'Программы'], ['/plans/base', 'Верх / Ноги / Верх'], ['/plans/new', 'Новая программа'], ['/library', 'Упражнения'], ['/progress', 'Прогресс'],
      ['/exercise/Barbell_Bench_Press_-_Medium_Grip', 'Жим штанги лёжа'], ['/history', 'История'], ['/history?view=calendar', 'История'], ['/muscles', 'Карта нагрузки'],
      ['/insights', 'Что проверить'], ['/workout/w0-0', 'Верх A']] as const) {
      await openPath(page, path)
      await expect(page.getByRole('heading', {level: 1, name: heading})).toBeVisible()
      await check(page, path)
    }
    await openPath(page, '/')
    await startToday(page)
    await logSet(page)
    await check(page, 'Тренировка')
    await page.getByRole('button', {name: 'Вся тренировка'}).click()
    await expect(page.getByRole('button', {name: 'Завершить тренировку'})).toBeVisible()
    await check(page, 'Журнал идущей тренировки')
  })
})

test.describe('узкий телефон 320×568', () => {
  test.use({viewport: {width: 320, height: 568}})

  test('экраны помещаются по ширине', async ({page, signedIn}) => {
    await signedIn(seedDiary)
    await expect(page.getByRole('region', {name: 'Тренировка дня'})).toBeVisible()
    await check(page, 'Сегодня')
    for (const [path, heading] of [['/plans', 'Программы'], ['/plans/base', 'Верх / Ноги / Верх'], ['/library', 'Упражнения'], ['/progress', 'Прогресс'],
      ['/exercise/Barbell_Bench_Press_-_Medium_Grip', 'Жим штанги лёжа'], ['/history', 'История'], ['/history?view=calendar', 'История'], ['/muscles', 'Карта нагрузки'],
      ['/insights', 'Что проверить'], ['/workout/w0-0', 'Верх A']] as const) {
      await openPath(page, path)
      await expect(page.getByRole('heading', {level: 1, name: heading})).toBeVisible()
      await check(page, path)
    }
    // Редактор с несохранёнными правками: плашка сохранения тоже помещается.
    await openPath(page, '/plans/base')
    await page.getByLabel('Название программы').fill('Очень длинное название программы для узкого экрана телефона')
    await expect(page.getByRole('region', {name: 'Сохранение программы'})).toBeVisible()
    await check(page, 'Редактор с правками')
  })

  test('тренировка: шаги веса и «Записать подход» на экране без прокрутки', async ({page, signedIn}) => {
    await signedIn(seedDiary)
    await startToday(page)
    await check(page, 'Тренировка')
    for (const name of ['Вес: минус 2,5', 'Вес: плюс 2,5', 'Повторения: минус 1', 'Повторения: плюс 1', 'Записать подход'])
      await expectInViewport(page, page.getByRole('button', {name}), name)
    await expectInViewport(page, page.getByRole('button', {name: /^Вес: .*Изменить/}), 'Вес')
    expect(await page.locator('.live-body').evaluate(node => node.scrollTop)).toBe(0)
    // С таймером отдыха главное действие по-прежнему под пальцем.
    await logSet(page)
    await expect(page.getByRole('timer')).toBeVisible()
    await check(page, 'Тренировка с отдыхом')
    await expectInViewport(page, page.getByRole('button', {name: 'Записать подход'}), 'Записать подход')
    await expectInViewport(page, page.getByRole('timer'), 'Таймер отдыха')
    for (const name of ['Вес: минус 2,5', 'Вес: плюс 2,5']) {
      const button = page.getByRole('button', {name})
      await button.scrollIntoViewIfNeeded()
      await expectInViewport(page, button, name + ' при отдыхе')
    }
    // Цифровая клавиатура и журнал.
    await page.getByRole('button', {name: /^Вес: .*Изменить/}).click()
    const pad = page.getByRole('dialog', {name: 'Вес'})
    for (const name of ['1', '0', 'Запятая', 'Стереть', 'Готово']) await expectInViewport(page, pad.getByRole('button', {name, exact: true}), 'клавиша ' + name)
    await pad.getByRole('button', {name: 'Закрыть'}).click()
    await page.getByRole('button', {name: 'Вся тренировка'}).click()
    await expect(page.getByRole('button', {name: 'Завершить тренировку'})).toBeVisible()
    await check(page, 'Журнал идущей тренировки')
    await expectInViewport(page, page.getByRole('button', {name: 'Завершить тренировку'}), 'Завершить тренировку')
    // Итог тренировки.
    await page.getByRole('button', {name: 'Завершить тренировку'}).click()
    await page.getByRole('dialog', {name: 'Завершить тренировку?'}).getByRole('button', {name: 'Завершить'}).click()
    await expect(page.getByRole('heading', {level: 1, name: /Тренировка (записана|с рекордом)/})).toBeVisible()
    await check(page, 'Итог тренировки')
    await page.getByRole('button', {name: 'Готово', exact: true}).scrollIntoViewIfNeeded()
    await check(page, 'Итог тренировки, низ')
  })
})
