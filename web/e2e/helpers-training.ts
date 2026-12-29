// Общие шаги для тестов тренировочной части: навигация, цифровая клавиатура, чтение данных сервера.
import {readFileSync} from 'node:fs'
import {expect, type Locator, type Page} from '@playwright/test'
import type {FakeServer} from './server'

export type SetData = {done?: boolean; weight?: number; reps?: number; rir?: number; kind?: string; seconds?: number; distance?: number}
export type ItemData = {id: string; name: string; exerciseId: string; sets: SetData[]; superset?: string; reps?: string; mode?: string}
export type WorkoutData = {date: string; name: string; finished?: boolean; trashedAt?: number; planId?: string; dayId?: string; items: ItemData[]}
export type PlanData = {name: string; versionOf?: string; revision?: number; days: {id: string; name: string; weekday?: number; items: {name: string; exerciseId: string; sets: number; reps: string; superset?: string; seconds?: number}[]}[]}

export type CatalogEntry = {id: string; name: string; english: string; primary: string; equipment: string; mode: string}
/** Каталог упражнений читается из исходников: ожидаемые числа считаются независимо от приложения. */
export const catalog = () => JSON.parse(readFileSync(new URL('../src/domain/catalog.json', import.meta.url), 'utf8')) as CatalogEntry[]

export const workoutsOn = (server: FakeServer, account: string) => server.list(account, 'workout').map(row => ({id: row.id, ...(row.data as WorkoutData)}))
export const plansOn = (server: FakeServer, account: string) => server.list(account, 'plan').map(row => ({id: row.id, ...(row.data as PlanData)}))
export const prefOn = <T = Record<string, unknown>>(server: FakeServer, account: string, id: string) => (server.get(account, 'pref', id)?.data || {}) as T
export const draftOn = (server: FakeServer, account: string) => workoutsOn(server, account).find(w => !w.finished && !w.trashedAt)

/** Тоннаж так, как его определяет продукт: выполненные подходы без разминки, вес × повторы. Считается в тесте отдельно от приложения. */
export const tonnage = (workout: {items: ItemData[]}, skip: (item: ItemData) => boolean = () => false) =>
  workout.items.filter(item => !skip(item)).flatMap(item => item.sets).filter(set => set.done && set.kind !== 'warmup').reduce((sum, set) => sum + (set.weight || 0) * (set.reps || 0), 0)

/** Раздел в навигации: нижняя панель на телефоне, боковая рейка на широком экране. */
export async function openTab(page: Page, name: 'Сегодня' | 'Программы' | 'Прогресс' | 'Профиль') {
  const wide = (page.viewportSize()?.width || 0) >= 900
  const bar = wide ? page.locator('aside.rail') : page.getByRole('navigation', {name: 'Основная навигация'})
  await bar.getByRole('button', {name, exact: true}).click()
}
/** Переход по адресу внутри приложения (как по закладке или ссылке). */
export async function openPath(page: Page, path: string) {
  await page.evaluate(target => { location.hash = target }, path)
}

export const startToday = async (page: Page) => {
  await page.getByRole('region', {name: 'Тренировка дня'}).getByRole('button', {name: 'Начать тренировку'}).click()
  await expect(page.getByRole('button', {name: 'Записать подход'})).toBeVisible()
}
export const logSet = (page: Page) => page.getByRole('button', {name: 'Записать подход'}).click()

/** Вводит число на своей цифровой клавиатуре (верхний открытый лист) и подтверждает. */
export async function typeNumber(page: Page, value: string, title?: string | RegExp) {
  const pad = title ? page.getByRole('dialog', {name: title}) : page.getByRole('dialog').last()
  await expect(pad).toBeVisible()
  for (const char of value) await pad.getByRole('button', {name: char === ',' ? 'Запятая' : char, exact: true}).click()
  await pad.getByRole('button', {name: 'Готово', exact: true}).click()
  await expect(pad).toBeHidden()
}
/** Поле NumberField по подписи внутри области. */
export const numberField = (scope: Page | Locator, label: string) =>
  scope.locator(`.field:has(> span:text-is("${label}"))`).getByRole('button')

/** Число из текста: «1 995 кг» → 1995, «12,5» → 12.5. */
export const toNumber = (text: string | null) => Number((text || '').replace(/[^\d,.-]/g, '').replace(',', '.'))

/** Страница не прокручивается по горизонтали. */
export async function expectNoSideScroll(page: Page, where: string) {
  const size = await page.evaluate(() => ({scroll: document.documentElement.scrollWidth, body: document.body.scrollWidth, width: window.innerWidth}))
  expect(size.scroll, `${where}: ширина содержимого страницы`).toBeLessThanOrEqual(size.width)
  expect(size.body, `${where}: ширина body`).toBeLessThanOrEqual(size.width)
}
/** Элемент целиком в пределах видимой области окна. */
export async function expectInViewport(page: Page, target: Locator, what: string) {
  // Листы и экран тренировки выезжают с анимацией: измеряем, когда она закончилась.
  await page.evaluate(() => Promise.all(document.getAnimations().filter(a => a.effect?.getComputedTiming().iterations !== Infinity).map(a => a.finished.catch(() => {}))))
  const box = await target.boundingBox(), view = page.viewportSize()!
  expect(box, `${what}: элемент должен быть на экране`).not.toBeNull()
  expect(box!.x, `${what}: левый край`).toBeGreaterThanOrEqual(0)
  expect(box!.y, `${what}: верхний край`).toBeGreaterThanOrEqual(0)
  expect(box!.x + box!.width, `${what}: правый край`).toBeLessThanOrEqual(view.width + 0.5)
  expect(box!.y + box!.height, `${what}: нижний край`).toBeLessThanOrEqual(view.height + 0.5)
}

/** Свайп по экрану тренировки: приложение слушает touchstart/touchend. */
export async function swipe(page: Page, from: {x: number; y: number}, to: {x: number; y: number}) {
  await page.locator('.live-body').evaluate((node, {from, to}) => {
    const fire = (type: string, point: {x: number; y: number}) => {
      const event = new Event(type, {bubbles: true, cancelable: true})
      const touch = {clientX: point.x, clientY: point.y, identifier: 1, target: node}
      Object.defineProperty(event, 'touches', {value: type === 'touchend' ? [] : [touch]})
      Object.defineProperty(event, 'changedTouches', {value: [touch]})
      node.dispatchEvent(event)
    }
    fire('touchstart', from); fire('touchend', to)
  }, {from, to})
}
