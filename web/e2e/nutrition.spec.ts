// Питание: еда (добавить, изменить, удалить с возвратом, повторить), вода, цели, дни не смешиваются.
import {day, seedDiary} from './data'
import {expect, synced, test} from './fixtures'
import {enterNumber, localOne, open, remote, TODAY} from './helpers-account'

type Food = {id: string; name: string; meal?: string; k?: number; p?: number; f?: number; c?: number}
const names = (data: {food?: Food[]} | null | undefined) => (data?.food || []).map(food => food.name)

test('еда: добавить, изменить и удалить с возвратом', async ({page, server, signedIn}) => {
  const user = await signedIn(seedDiary)
  await open(page, '/nutrition')
  const food = page.getByRole('region', {name: 'Еда за день'})
  await expect(food.getByRole('listitem')).toHaveCount(2)

  await food.getByRole('button', {name: 'Добавить еду'}).click()
  const sheet = page.getByRole('dialog', {name: 'Добавить еду'})
  await expect(sheet.getByRole('button', {name: 'Добавить в день'})).toBeDisabled()
  await sheet.getByLabel('Что съел').fill('Творог 5%')
  await sheet.getByLabel('Приём пищи').selectOption('Перекус')
  await enterNumber(page, sheet, 'Калории', '180')
  await enterNumber(page, sheet, 'Белки', '32,5')
  await sheet.getByRole('button', {name: 'Добавить в день'}).click()
  await expect(food.getByRole('listitem')).toHaveCount(3)
  await expect(page.getByRole('region', {name: 'Итог дня'}).getByText('1 240')).toBeVisible()     // 420 + 640 + 180
  const local = await localOne(page, user.id, 'day', TODAY)
  expect(local!.food).toHaveLength(3)
  expect(local!.food[2]).toMatchObject({name: 'Творог 5%', meal: 'Перекус', k: 180, p: 32.5})
  expect(local!.water).toBe(1250)                                                               // вода дня не задета

  // Правка записи.
  await food.getByRole('button', {name: 'Изменить: Творог 5%'}).click()
  const edit = page.getByRole('dialog', {name: 'Изменить запись'})
  await edit.getByLabel('Что съел').fill('Творог 9%')
  await enterNumber(page, edit, 'Жиры', '18')
  await edit.getByRole('button', {name: 'Сохранить изменения'}).click()
  await synced(page)
  const saved = remote(server, user.id, 'day', TODAY)!
  expect(saved.food).toHaveLength(3)
  expect(saved.food[2]).toEqual({id: local!.food[2].id, name: 'Творог 9%', meal: 'Перекус', k: 180, p: 32.5, f: 18})

  // Удаление и возврат на прежнее место.
  await food.getByRole('button', {name: 'Удалить: Овсянка с бананом'}).click()
  await expect(food.getByRole('listitem')).toHaveCount(2)
  expect(names(await localOne(page, user.id, 'day', TODAY))).toEqual(['Курица с рисом', 'Творог 9%'])
  await page.getByRole('button', {name: 'Вернуть'}).click()
  await expect(food.getByRole('listitem')).toHaveCount(3)
  await synced(page)
  expect(names(remote(server, user.id, 'day', TODAY))).toEqual(['Овсянка с бананом', 'Курица с рисом', 'Творог 9%'])
})

test('знакомый продукт подставляет прошлые значения, «Повторить» копирует запись в другой день', async ({page, server, signedIn}) => {
  const user = await signedIn(seedDiary)
  await open(page, '/nutrition')
  await page.getByRole('button', {name: 'Предыдущий день'}).click()
  await expect(page.getByRole('group', {name: 'День'})).toContainText('Вчера')
  await expect(page.getByText('За этот день записей нет')).toBeVisible()

  const repeat = page.getByRole('region', {name: 'Повторить из истории'})
  await repeat.getByRole('button', {name: 'Повторить: Курица с рисом'}).click()
  const food = page.getByRole('region', {name: 'Еда за день'})
  await expect(food.getByRole('button', {name: 'Изменить: Курица с рисом'})).toBeVisible()
  await expect(repeat.getByRole('button', {name: 'Повторить: Курица с рисом'})).toHaveCount(0)   // уже добавлено в этот день

  await food.getByRole('button', {name: 'Добавить еду'}).click()
  const sheet = page.getByRole('dialog', {name: 'Добавить еду'})
  await sheet.getByLabel('Что съел').fill('овсянка с бананом')
  await expect(sheet.getByRole('button', {name: /^Калории/})).toContainText('420')
  await sheet.getByRole('button', {name: 'Добавить в день'}).click()
  await synced(page)

  const yesterday = remote(server, user.id, 'day', day(1))!
  expect(yesterday.date).toBe(day(1))
  expect(yesterday.food.map((item: Food) => [item.name, item.k, item.p])).toEqual([['Курица с рисом', 640, 48], ['овсянка с бананом', 420, 14]])
  const todayFood = remote(server, user.id, 'day', TODAY)!.food as Food[]
  expect(todayFood.map(item => item.id)).toEqual(['f1', 'f2'])                                   // сегодняшний день не изменился
  expect(yesterday.food.every((item: Food) => !['f1', 'f2'].includes(item.id))).toBe(true)        // у копий свои идентификаторы

  await page.getByRole('button', {name: 'Вернуться к сегодня'}).click()
  await expect(food.getByRole('listitem')).toHaveCount(2)
  await expect(page.getByRole('button', {name: 'Следующий день'})).toBeDisabled()                // в будущее листать нельзя
})

test('вода: добавить, убрать, сбросить и вернуть', async ({page, server, signedIn}) => {
  const user = await signedIn(seedDiary)
  await open(page, '/nutrition')
  const water = page.getByRole('region', {name: 'Вода'})
  await expect(water.getByText('1 250')).toBeVisible()
  await water.getByRole('button', {name: '+250 мл, добавить воду'}).click()
  await water.getByRole('button', {name: '+250 мл, добавить воду'}).click()
  await expect(water.getByText('1 750')).toBeVisible()
  await water.getByRole('button', {name: '−250 мл, убрать воду'}).click()
  await expect(water.getByText('1 500')).toBeVisible()
  expect((await localOne(page, user.id, 'day', TODAY))!.water).toBe(1500)
  await water.getByRole('button', {name: 'Сбросить'}).click()
  await expect(water.getByRole('button', {name: '−250 мл, убрать воду'})).toBeDisabled()
  expect((await localOne(page, user.id, 'day', TODAY))!.water).toBe(0)
  await page.getByRole('button', {name: 'Вернуть'}).click()
  await expect(water.getByText('1 500')).toBeVisible()
  await synced(page)
  const saved = remote(server, user.id, 'day', TODAY)!
  expect(saved.water).toBe(1500)
  expect(saved.food).toHaveLength(2)                                                             // еда не пострадала

  // Вода другого дня считается отдельно.
  await page.getByRole('button', {name: 'Предыдущий день'}).click()
  await water.getByRole('button', {name: '+250 мл, добавить воду'}).click()
  await synced(page)
  expect(remote(server, user.id, 'day', day(1))).toEqual({date: day(1), water: 250})
  expect(remote(server, user.id, 'day', TODAY)!.water).toBe(1500)
})

test('цели на день меняются и синхронизируются', async ({page, server, signedIn}) => {
  const user = await signedIn(seedDiary)
  await open(page, '/nutrition')
  await expect(page.getByRole('region', {name: 'Итог дня'}).getByText('Калории · цель 2 600')).toBeVisible()
  await page.getByRole('button', {name: 'Цели'}).click()
  const sheet = page.getByRole('dialog', {name: 'Цели на день'})
  await enterNumber(page, sheet, 'Калории', '2800')
  await enterNumber(page, sheet, 'Вода', '3000')
  // Пустое поле — «без цели»: стираем цель по жирам.
  await sheet.getByRole('button', {name: /^Жиры/}).click()
  const pad = page.getByRole('dialog', {name: 'Жиры', exact: true})
  await pad.getByRole('button', {name: 'Стереть'}).click()
  await pad.getByRole('button', {name: 'Готово'}).click()
  await sheet.getByRole('button', {name: 'Сохранить цели'}).click()
  await expect(page.getByRole('region', {name: 'Итог дня'}).getByText('Калории · цель 2 800')).toBeVisible()
  await expect(page.getByRole('region', {name: 'Вода'}).getByText('цель 3 000 мл')).toBeVisible()
  await synced(page)
  expect(remote(server, user.id, 'pref', 'nutrition')).toEqual({k: 2800, p: 160, c: 300, water: 3000})
})

test('новый пользователь: пустой день, первая запись создаёт день', async ({page, server, signedIn}) => {
  const user = await signedIn()
  await open(page, '/nutrition')
  await expect(page.getByText('Сегодня ещё ничего не записано')).toBeVisible()
  await expect(page.getByRole('region', {name: 'Повторить из истории'})).toHaveCount(0)
  await page.getByRole('button', {name: 'Добавить еду'}).click()
  const sheet = page.getByRole('dialog', {name: 'Добавить еду'})
  await sheet.getByLabel('Что съел').fill('Яблоко')
  await sheet.getByRole('button', {name: 'Добавить в день'}).click()
  await synced(page)
  const saved = remote(server, user.id, 'day', TODAY)!
  expect(saved.date).toBe(TODAY)
  expect(saved.food).toHaveLength(1)
  expect(saved.food[0]).toMatchObject({name: 'Яблоко', meal: 'Ужин'})                             // 18:30 — ужин
})
