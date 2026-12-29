// Замеры тела: добавление на сегодня и на прошлую дату, правка, удаление, график.
import {seedDiary} from './data'
import {expect, localRecords, synced, test} from './fixtures'
import {enterNumber, localOne, open, remote, TODAY} from './helpers-account'

test('первый замер на сегодня сохраняется на устройстве и уходит на сервер', async ({page, server, signedIn}) => {
  const user = await signedIn()
  await open(page, '/body')
  await page.getByRole('button', {name: 'Добавить первый замер'}).click()
  const sheet = page.getByRole('dialog', {name: 'Новый замер'})
  await expect(sheet.getByRole('button', {name: 'Сохранить замер'})).toBeDisabled()      // пустой замер сохранить нельзя
  await enterNumber(page, sheet, 'Вес', '82,5')
  await enterNumber(page, sheet, 'Талия', '88')
  await sheet.getByRole('button', {name: 'Сохранить замер'}).click()
  await expect(sheet).toHaveCount(0)
  await expect(page.getByRole('region', {name: 'История замеров'}).getByText('вес 82,5 кг · талия 88 см')).toBeVisible()
  expect(await localOne(page, user.id, 'body', TODAY)).toEqual({date: TODAY, weight: 82.5, waist: 88})
  await synced(page)
  expect(remote(server, user.id, 'body', TODAY)).toEqual({date: TODAY, weight: 82.5, waist: 88})
})

test('замер на прошлую дату, правка и удаление с возвратом', async ({page, server, signedIn}) => {
  const user = await signedIn(seedDiary)
  const before = server.list(user.id, 'body').length
  await open(page, '/body')
  await page.getByRole('button', {name: 'Замер', exact: true}).click()
  const sheet = page.getByRole('dialog', {name: 'Новый замер'})
  await sheet.getByLabel('Дата').fill('2026-12-20')
  await enterNumber(page, sheet, 'Вес', '81,3')
  await enterNumber(page, sheet, 'Бицепс', '38')
  await sheet.getByRole('button', {name: 'Сохранить замер'}).click()
  await synced(page)
  expect(remote(server, user.id, 'body', '2026-12-20')).toEqual({date: '2026-12-20', weight: 81.3, arm: 38})
  expect(server.list(user.id, 'body')).toHaveLength(before + 1)

  // Правка: меняем вес, остальное остаётся.
  await page.getByRole('button', {name: 'Изменить замер за 20 декабря'}).click()
  const edit = page.getByRole('dialog', {name: 'Замер · 20 декабря'})
  await enterNumber(page, edit, 'Вес', '80,9')
  await edit.getByRole('button', {name: 'Сохранить замер'}).click()
  await expect(page.getByText('вес 80,9 кг · бицепс 38 см')).toBeVisible()
  await synced(page)
  expect(remote(server, user.id, 'body', '2026-12-20')).toEqual({date: '2026-12-20', weight: 80.9, arm: 38})

  // Удаление и возврат.
  await page.getByRole('button', {name: 'Удалить замер за 20 декабря'}).click()
  await expect(page.getByText('вес 80,9 кг · бицепс 38 см')).toHaveCount(0)
  expect(await localOne(page, user.id, 'body', '2026-12-20')).toBeUndefined()
  await page.getByRole('button', {name: 'Вернуть'}).click()
  await expect(page.getByText('вес 80,9 кг · бицепс 38 см')).toBeVisible()
  await synced(page)
  expect(remote(server, user.id, 'body', '2026-12-20')).toEqual({date: '2026-12-20', weight: 80.9, arm: 38})

  // Удаление окончательное: на сервере остаётся надгробие, в списке записи нет.
  await page.getByRole('button', {name: 'Удалить замер за 20 декабря'}).click()
  await synced(page)
  expect(remote(server, user.id, 'body', '2026-12-20')).toBeNull()
  expect(server.list(user.id, 'body')).toHaveLength(before)
  expect((await localRecords(page, user.id, 'body')).some(record => record.id === '2026-12-20')).toBe(false)
})

test('замер на дату, где уже есть запись, дополняет её, а будущая дата не принимается', async ({page, server, signedIn}) => {
  const user = await signedIn(seedDiary)
  const existing = server.list(user.id, 'body').at(-1)!
  const data = existing.data as {date: string; weight: number; waist: number; chest: number}
  await open(page, '/body')
  await page.getByRole('button', {name: 'Замер', exact: true}).click()
  const sheet = page.getByRole('dialog', {name: 'Новый замер'})
  await sheet.getByLabel('Дата').fill('2026-12-30')
  await enterNumber(page, sheet, 'Икра', '39')
  await expect(sheet.getByRole('button', {name: 'Сохранить замер'})).toBeDisabled()
  await sheet.getByLabel('Дата').fill(data.date)
  await expect(sheet.getByText('На эту дату уже есть замер')).toBeVisible()
  await sheet.getByRole('button', {name: 'Сохранить замер'}).click()
  await synced(page)
  expect(remote(server, user.id, 'body', data.date)).toEqual({...data, calf: 39})
})

test('переключение показателя меняет график', async ({page, signedIn}) => {
  await signedIn(seedDiary)
  await open(page, '/body')
  const chart = page.getByRole('region', {name: 'График'})
  await expect(chart.getByRole('button', {name: 'Вес'})).toHaveAttribute('aria-pressed', 'true')
  await expect(chart.getByRole('img', {name: /График: 12 точек, от 80,2 до 84 кг/})).toBeVisible()
  await chart.getByRole('button', {name: 'Талия'}).click()
  await expect(chart.getByRole('button', {name: 'Талия'})).toHaveAttribute('aria-pressed', 'true')
  await expect(chart.getByRole('img', {name: /График: 12 точек, от 84,7 до 88 см/})).toBeVisible()
  await chart.getByRole('button', {name: 'Икра'}).click()
  await expect(chart.getByText('Для показателя «икра» пока нет значений')).toBeVisible()
  // Плитка «Сейчас» тоже выбирает показатель.
  await page.getByRole('region', {name: 'Последние значения'}).getByRole('button', {name: /Грудь/}).click()
  await expect(chart.getByRole('button', {name: 'Грудь'})).toHaveAttribute('aria-pressed', 'true')
  await expect(chart.getByRole('img', {name: /от 104 до 106,2 см/})).toBeVisible()
})
