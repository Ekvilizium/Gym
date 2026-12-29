// Библиотека упражнений: поиск, фильтры, карточка, избранное, свои упражнения.
import {seedDiary} from './data'
import {expect, localRecords, synced, test} from './fixtures'
import {catalog, openTab, prefOn, toNumber} from './helpers-training'

const openLibrary = async (page: import('@playwright/test').Page) => {
  await openTab(page, 'Программы')
  await page.getByRole('button', {name: /Библиотека упражнений/}).click()
  await expect(page.getByRole('heading', {level: 1, name: 'Упражнения'})).toBeVisible()
}

test('поиск по-русски и по-английски, фильтры по мышцам и оборудованию', async ({page, signedIn}) => {
  await signedIn()
  await openLibrary(page)
  const all = catalog()
  const results = page.getByRole('region', {name: 'Результаты'})
  const found = results.getByRole('status')
  await expect(found).toHaveText(/Найдено:/)
  expect(toNumber(await found.textContent())).toBe(all.length)        // без фильтров — весь каталог

  const search = page.getByRole('searchbox', {name: 'Поиск упражнения'})
  await search.fill('жим штанги лёжа')
  await expect(results.getByRole('button', {name: /^Жим штанги лёжа Грудь · Штанга/})).toBeVisible()
  await expect.poll(async () => toNumber(await found.textContent())).toBeLessThan(40)

  // По английскому названию находится то же упражнение с русским именем.
  await search.fill('bench press medium grip')
  await expect(results.getByRole('button', {name: /^Жим штанги лёжа Грудь · Штанга/})).toBeVisible()
  await search.fill('zzzqqq')
  await expect(found).toHaveText('Ничего не найдено')
  await expect(results.getByRole('button', {name: /Добавить «zzzqqq» как своё/})).toBeVisible()
  await results.getByRole('button', {name: 'Сбросить фильтры'}).click()
  await expect(search).toHaveValue('')

  // Фильтры: число результатов совпадает с независимым подсчётом по каталогу.
  const filters = page.getByRole('complementary', {name: 'Поиск и фильтры'})
  await filters.getByRole('group', {name: 'Группа мышц'}).getByRole('button', {name: 'Бицепс'}).click()
  const biceps = all.filter(item => item.primary === 'Бицепс')
  await expect.poll(async () => toNumber(await found.textContent())).toBe(biceps.length)
  await filters.getByRole('group', {name: 'Оборудование'}).getByRole('button', {name: 'EZ-штанга'}).click()
  const ez = biceps.filter(item => item.equipment === 'e-z curl bar')
  expect(ez.length).toBeGreaterThan(0)
  await expect.poll(async () => toNumber(await found.textContent())).toBe(ez.length)
  await expect(results.locator('.plain-list > div')).toHaveCount(ez.length)
  for (const item of ez) await expect(results.getByRole('button', {name: new RegExp('^' + item.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' Бицепс · EZ-штанга')})).toBeVisible()
  // Повторное нажатие снимает фильтр.
  await filters.getByRole('group', {name: 'Оборудование'}).getByRole('button', {name: 'EZ-штанга'}).click()
  await expect.poll(async () => toNumber(await found.textContent())).toBe(biceps.length)
})

test('карточка упражнения и избранное: сохраняется в настройках библиотеки', async ({page, server, signedIn}) => {
  const user = await signedIn(seedDiary)
  await openLibrary(page)
  await page.getByRole('searchbox', {name: 'Поиск упражнения'}).fill('жим штанги лёжа')
  const results = page.getByRole('region', {name: 'Результаты'})
  await results.getByRole('button', {name: /^Жим штанги лёжа Грудь · Штанга/}).click()
  const card = page.getByRole('dialog', {name: 'Жим штанги лёжа'})
  await expect(card.locator('dl')).toContainText('Грудь')
  await expect(card.locator('dl')).toContainText('Штанга')
  await expect(card.locator('dl')).toContainText('Вес и повторения')
  await expect(card).toContainText('В твоих тренировках — 12 раз')    // 12 недель по одному разу
  await card.getByRole('button', {name: 'Добавить в избранное'}).click()
  await expect(card.getByRole('button', {name: 'Убрать из избранного'}).first()).toHaveAttribute('aria-pressed', 'true')
  await synced(page)
  expect(prefOn<{favorites?: string[]}>(server, user.id, 'library').favorites).toEqual(['Barbell_Bench_Press_-_Medium_Grip'])
  await card.getByRole('button', {name: 'Закрыть'}).click()

  // Звезда в списке добавляет второе; раздел «Избранные» показывает оба.
  await page.getByRole('searchbox', {name: 'Поиск упражнения'}).fill('приседания')
  await results.getByRole('button', {name: 'Добавить «Приседания» в избранное'}).click()
  await page.getByRole('searchbox', {name: 'Поиск упражнения'}).fill('')
  await page.getByRole('group', {name: 'Раздел'}).getByRole('button', {name: 'Избранные'}).click()
  await expect(results.locator('.plain-list > div')).toHaveCount(2)
  await synced(page)
  expect(prefOn<{favorites?: string[]}>(server, user.id, 'library').favorites).toEqual(['Barbell_Squat', 'Barbell_Bench_Press_-_Medium_Grip'])
  const local = (await localRecords(page, user.id, 'pref')).find(record => record.id === 'library')!
  expect((local.data as {favorites: string[]}).favorites).toHaveLength(2)

  // После перезагрузки избранное на месте, снятие звезды тоже сохраняется.
  await page.reload()
  await page.getByRole('group', {name: 'Раздел'}).getByRole('button', {name: 'Избранные'}).click()
  await expect(results.locator('.plain-list > div')).toHaveCount(2)
  await results.getByRole('button', {name: 'Убрать «Приседания» из избранного'}).click()
  await expect(results.locator('.plain-list > div')).toHaveCount(1)
  await synced(page)
  expect(prefOn<{favorites?: string[]}>(server, user.id, 'library').favorites).toEqual(['Barbell_Bench_Press_-_Medium_Grip'])

  // Из карточки — в статистику упражнения.
  await results.getByRole('button', {name: /^Жим штанги лёжа Грудь/}).click()
  await card.getByRole('button', {name: 'История и графики'}).click()
  await expect(page).toHaveURL(/#\/exercise\/Barbell_Bench_Press_-_Medium_Grip$/)
  await expect(page.getByRole('heading', {level: 1, name: 'Жим штанги лёжа'})).toBeVisible()
})

test('своё упражнение: создать, изменить, удалить', async ({page, server, signedIn}) => {
  const user = await signedIn()
  await openLibrary(page)
  await page.getByRole('button', {name: 'Своё упражнение'}).click()
  const form = page.getByRole('dialog', {name: 'Своё упражнение'})
  // Дубликат каталога не создаётся.
  await form.getByLabel('Название').fill('Жим штанги лёжа')
  await expect(form.getByRole('alert')).toContainText('Такое упражнение уже есть в каталоге')
  await expect(form.getByRole('button', {name: 'Сохранить упражнение'})).toBeDisabled()
  await form.getByLabel('Название').fill('Жим в тренажёре № 7')
  await form.getByLabel('Основная группа мышц').selectOption('Плечи')
  await form.getByRole('group', {name: 'Дополнительные мышцы'}).getByRole('button', {name: 'Трицепс'}).click()
  await form.getByLabel('Оборудование').selectOption({label: 'Тренажёры'})
  await form.getByRole('button', {name: 'Сохранить упражнение'}).click()

  // После сохранения открывается карточка нового упражнения.
  const card = page.getByRole('dialog', {name: 'Жим в тренажёре № 7'})
  await expect(card.locator('dl')).toContainText('Плечи')
  await expect(card.locator('dl')).toContainText('Трицепс')
  await synced(page)
  let mine = server.list(user.id, 'exercise')
  expect(mine).toHaveLength(1)
  expect(mine[0].id).toMatch(/^personal-/)
  expect(mine[0].data).toEqual({name: 'Жим в тренажёре № 7', primary: 'Плечи', secondary: ['Трицепс'], equipment: 'machine', mode: 'strength'})

  await card.getByRole('button', {name: 'Изменить'}).click()
  const edit = page.getByRole('dialog', {name: 'Изменить упражнение'})
  await expect(edit.getByLabel('Название')).toHaveValue('Жим в тренажёре № 7')
  await edit.getByLabel('Название').fill('Жим в тренажёре № 8')
  await edit.getByLabel('Как записывать').selectOption({label: 'Свой вес'})
  await edit.getByRole('button', {name: 'Сохранить упражнение'}).click()
  const renamed = page.getByRole('dialog', {name: 'Жим в тренажёре № 8'})
  await expect(renamed.locator('dl')).toContainText('Свой вес')
  await synced(page)
  mine = server.list(user.id, 'exercise')
  expect(mine).toHaveLength(1)
  expect(mine[0].data).toMatchObject({name: 'Жим в тренажёре № 8', mode: 'body', primary: 'Плечи'})
  await renamed.getByRole('button', {name: 'Закрыть'}).click()

  // Своё упражнение ищется и помечено как «моё».
  const results = page.getByRole('region', {name: 'Результаты'})
  await page.getByRole('group', {name: 'Раздел'}).getByRole('button', {name: 'Мои'}).click()
  await expect(results.locator('.plain-list > div')).toHaveCount(1)
  await expect(results.getByText('Плечи · Тренажёры · моё')).toBeVisible()
  await results.getByRole('button', {name: /^Жим в тренажёре № 8/}).click()
  await renamed.getByRole('button', {name: 'Удалить'}).click()
  const confirm = page.getByRole('dialog', {name: 'Удалить упражнение?'})
  await confirm.getByRole('button', {name: 'Удалить упражнение'}).click()
  await expect(renamed).toBeHidden()
  await expect(results.getByRole('heading', {name: 'Своих упражнений пока нет'})).toBeVisible()
  await synced(page)
  expect(server.list(user.id, 'exercise')).toHaveLength(0)
  expect(await localRecords(page, user.id, 'exercise')).toHaveLength(0)
})

test('своё упражнение работает в тренировке, а переименование доходит до истории', async ({page, server, signedIn}) => {
  const user = await signedIn()
  await openLibrary(page)
  await page.getByRole('searchbox', {name: 'Поиск упражнения'}).fill('Тяга в рычажном № 3')
  await page.getByRole('button', {name: 'Добавить «Тяга в рычажном № 3» как своё'}).click()
  const form = page.getByRole('dialog', {name: 'Своё упражнение'})
  await expect(form.getByLabel('Название')).toHaveValue('Тяга в рычажном № 3')
  await form.getByLabel('Основная группа мышц').selectOption('Спина')
  await form.getByRole('button', {name: 'Сохранить упражнение'}).click()
  await page.getByRole('dialog', {name: 'Тяга в рычажном № 3'}).getByRole('button', {name: 'Закрыть'}).click()
  await synced(page)
  const id = server.list(user.id, 'exercise')[0].id

  // Свободная тренировка с этим упражнением.
  await openTab(page, 'Сегодня')
  await page.getByRole('button', {name: 'Свободная тренировка'}).click()
  await page.getByRole('dialog', {name: 'Выбор тренировки'}).getByRole('button', {name: /Свободная тренировка/}).click()
  const picker = page.getByRole('dialog', {name: 'С чего начнём?'})
  await picker.getByRole('group', {name: 'Раздел'}).getByRole('button', {name: 'Мои'}).click()
  await picker.getByRole('button', {name: /^Тяга в рычажном № 3 Спина/}).click()
  await expect(page.getByRole('heading', {name: 'Тяга в рычажном № 3'})).toBeVisible()
  await synced(page)
  const draft = server.list(user.id, 'workout')[0]
  expect((draft.data as {items: {exerciseId: string}[]}).items[0].exerciseId).toBe(id)

  // Переименование в библиотеке меняет название и в идущей тренировке.
  await page.getByRole('button', {name: 'Свернуть тренировку'}).click()
  await openLibrary(page)
  await page.getByRole('group', {name: 'Раздел'}).getByRole('button', {name: 'Мои'}).click()
  await page.getByRole('region', {name: 'Результаты'}).getByRole('button', {name: /^Тяга в рычажном № 3/}).click()
  await page.getByRole('dialog', {name: 'Тяга в рычажном № 3'}).getByRole('button', {name: 'Изменить'}).click()
  const edit = page.getByRole('dialog', {name: 'Изменить упражнение'})
  await edit.getByLabel('Название').fill('Тяга в рычажном № 4')
  await edit.getByRole('button', {name: 'Сохранить упражнение'}).click()
  await synced(page)
  expect((server.get(user.id, 'workout', draft.id)!.data as {items: {name: string; exerciseId: string}[]}).items[0]).toMatchObject({name: 'Тяга в рычажном № 4', exerciseId: id})
})
