// Программы: готовые шаблоны, редактор, версии, копия и удаление.
import {seedDiary, seedPlan, PLAN} from './data'
import {expect, localRecords, synced, test} from './fixtures'
import {numberField, openTab, plansOn, prefOn, typeNumber, workoutsOn, type PlanData} from './helpers-training'

test('новичок выбирает готовую программу: фильтры, предпросмотр, «Добавить и выбрать»', async ({page, server, signedIn}) => {
  const user = await signedIn()
  await page.getByRole('button', {name: 'Выбрать программу'}).click()
  await expect(page).toHaveURL(/#\/plans$/)
  const ready = page.getByRole('region', {name: 'Готовые программы'})
  await ready.getByRole('group', {name: 'Категория программы'}).getByRole('button', {name: 'Мужские'}).click()
  await ready.getByRole('group', {name: 'Цель тренировок'}).getByRole('button', {name: 'Сила', exact: true}).click()
  // В каталоге ровно один мужской шаблон на силу.
  await expect(ready.locator('ul.list > li')).toHaveCount(1)
  await ready.getByRole('button', {name: /Силовая база · 3 дня/}).click()
  const preview = page.getByRole('dialog', {name: 'Силовая база · 3 дня'})
  await expect(preview.getByText('3 дня в неделю')).toBeVisible()
  await expect(preview.getByText('Жим ногами')).toBeVisible()          // первый день раскрыт
  await expect(preview.getByText('3 × 5–6').or(preview.getByText('2 × 5–6')).first()).toBeVisible()
  await preview.getByRole('button', {name: 'Добавить и выбрать'}).click()
  await expect(preview).toBeHidden()

  const mine = page.getByRole('region', {name: 'Мои программы'})
  await expect(mine.getByRole('button', {name: /^Силовая база · 3 дня\s*активная/})).toBeVisible()
  await synced(page)
  const plans = plansOn(server, user.id)
  expect(plans).toHaveLength(1)
  expect(plans[0].name).toBe('Силовая база · 3 дня')
  expect(plans[0].days.map(day => day.name)).toEqual(['Всё тело', 'Всё тело B', 'Всё тело'])
  expect(plans[0].days[0].items[0]).toMatchObject({name: 'Жим ногами', reps: '5–6'})
  expect(prefOn<{activePlan?: string}>(server, user.id, 'training').activePlan).toBe(plans[0].id)

  // «Сегодня» знает программу и предлагает её первый день.
  await openTab(page, 'Сегодня')
  const main = page.getByRole('region', {name: 'Тренировка дня'})
  await expect(main.getByText('Силовая база · 3 дня')).toBeVisible()
  // Программу ещё ни разу не выполняли — первый день предлагается сразу, даже если по расписанию сегодня не он.
  await expect(main.getByRole('heading', {name: 'Всё тело'})).toBeVisible()
  await main.getByRole('button', {name: 'Начать тренировку'}).click()
  await expect(page.getByRole('heading', {name: 'Жим ногами'})).toBeVisible()
  await synced(page)
  const draft = workoutsOn(server, user.id).find(w => !w.finished)!
  expect(draft).toMatchObject({planId: plans[0].id, dayId: plans[0].days[0].id, name: 'Всё тело'})
})

test('короткий комплекс без дней недели сразу предлагается на «Сегодня»', async ({page, signedIn}) => {
  await signedIn()
  await openTab(page, 'Программы')
  const ready = page.getByRole('region', {name: 'Готовые программы'})
  await ready.getByRole('group', {name: 'Категория программы'}).getByRole('button', {name: 'Точечные тренировки'}).click()
  const first = ready.locator('ul.list > li').first()
  const name = (await first.locator('.item-title').innerText()).trim()
  await first.getByRole('button').click()
  const preview = page.getByRole('dialog', {name})
  const firstExercise = (await preview.locator('ol li .grow').first().innerText()).trim()
  await preview.getByRole('button', {name: 'Добавить и выбрать'}).click()
  await openTab(page, 'Сегодня')
  const main = page.getByRole('region', {name: 'Тренировка дня'})
  await expect(main.getByText(name)).toBeVisible()
  await main.getByRole('button', {name: 'Начать тренировку'}).click()
  await expect(page.getByRole('heading', {name: firstExercise})).toBeVisible()
})

test('программа с нуля: дни, упражнения из каталога, подходы, порядок, суперсет — всё сохраняется', async ({page, server, signedIn}) => {
  const user = await signedIn()
  await openTab(page, 'Программы')
  await page.getByRole('button', {name: 'Собрать свою'}).click()
  await expect(page.getByRole('heading', {name: 'Новая программа'})).toBeVisible()
  await page.getByLabel('Название программы').fill('Моя сила')

  const day1 = page.getByRole('region', {name: /^День 1:/})
  await day1.getByLabel('Название дня').fill('Жим и присед')
  await day1.getByLabel('День недели').selectOption({label: 'Вторник'})
  await day1.getByRole('button', {name: 'Добавить упражнения'}).click()
  const picker = page.getByRole('dialog', {name: /Упражнения · Жим и присед/})
  const search = picker.getByRole('searchbox', {name: 'Поиск упражнения'})
  await search.fill('жим штанги лёжа')
  await picker.getByRole('button', {name: /^Жим штанги лёжа Грудь/}).click()
  await search.fill('barbell squat')                                   // поиск по английскому названию
  await picker.getByRole('button', {name: /^Приседания Ноги/}).click()
  await search.fill('планка')
  await picker.getByRole('button', {name: /^Планка Пресс/}).click()
  await picker.getByRole('button', {name: 'Добавить: 3'}).click()
  await expect(picker).toBeHidden()

  const rows = day1.locator('ol.planeditor-items > li')
  await expect(rows).toHaveCount(3)
  const bench = rows.filter({hasText: 'Жим штанги лёжа'})
  await numberField(bench, 'Подходы').click()
  await typeNumber(page, '5', 'Подходы')
  await bench.getByLabel('Повторы').fill('4–6')
  // Упражнение на время записывается секундами, а не повторами.
  const plank = rows.filter({hasText: 'Планка'})
  await expect(plank.getByLabel('Повторы')).toHaveCount(0)
  await numberField(plank, 'Цель, секунды').click()
  await typeNumber(page, '75', 'Цель, секунды')

  // Порядок: кнопкой «ниже» жим уходит на второе место.
  await day1.getByRole('button', {name: 'Опустить «Жим штанги лёжа» ниже'}).click()
  await expect(rows.nth(0)).toContainText('Приседания')
  await expect(rows.nth(1)).toContainText('Жим штанги лёжа')
  await expect(day1.getByRole('button', {name: 'Поднять «Приседания» выше'})).toBeDisabled()

  // Суперсет: приседания + жим.
  await day1.getByRole('button', {name: 'Нагрузка и приоритет: Приседания'}).click()
  const load = page.getByRole('dialog', {name: 'Приседания'})
  await load.getByRole('switch', {name: 'Суперсет со следующим упражнением'}).click()
  await expect(load.getByRole('switch', {name: 'Суперсет со следующим упражнением'})).toHaveAttribute('aria-checked', 'true')
  await load.getByRole('button', {name: 'Готово'}).click()
  await expect(rows.nth(0).getByText('Суперсет со следующим')).toBeVisible()

  // Второй день.
  await page.getByRole('group', {name: 'День программы'}).getByRole('button', {name: 'День', exact: true}).click()
  const day2 = page.getByRole('region', {name: /^День 2:/})
  await day2.getByLabel('Название дня').fill('Спина')
  await day2.getByRole('button', {name: 'Добавить упражнения'}).click()
  const picker2 = page.getByRole('dialog', {name: /Упражнения · Спина/})
  await picker2.getByRole('group', {name: 'Группа мышц'}).getByRole('button', {name: 'Спина'}).click()
  await picker2.getByRole('searchbox').fill('горизонтальная тяга блока')
  await picker2.getByRole('button', {name: /^Горизонтальная тяга блока Спина/}).click()
  await picker2.getByRole('button', {name: 'Добавить: 1'}).click()
  await expect(day2.locator('ol.planeditor-items > li')).toHaveCount(1)

  await page.getByRole('region', {name: 'Сохранение программы'}).getByRole('button', {name: 'Сохранить'}).click()
  await expect(page).toHaveURL(/#\/plans\/(?!new)[\w-]+$/)
  await expect(page.getByRole('heading', {level: 1, name: 'Моя сила'})).toBeVisible()
  await synced(page)

  const [plan] = plansOn(server, user.id)
  expect(plan.name).toBe('Моя сила')
  expect(plan.days.map(day => day.name)).toEqual(['Жим и присед', 'Спина'])
  expect(plan.days[0].weekday).toBe(2)
  const [squat, press, hold] = plan.days[0].items
  expect([squat.name, press.name, hold.name]).toEqual(['Приседания', 'Жим штанги лёжа', 'Планка'])
  expect(squat.exerciseId).toBe('Barbell_Squat')
  expect(press).toMatchObject({sets: 5, reps: '4–6', exerciseId: 'Barbell_Bench_Press_-_Medium_Grip'})
  expect(hold.seconds).toBe(75)
  expect(squat.superset).toBeTruthy()
  expect(press.superset).toBe(squat.superset)
  expect(hold.superset).toBeUndefined()
  expect(plan.days[1].items.map(item => item.name)).toEqual(['Горизонтальная тяга блока'])
  expect(prefOn<{activePlan?: string}>(server, user.id, 'training').activePlan).toBe(plan.id)   // первая программа становится активной

  // Открываем заново — редактор показывает сохранённое.
  await page.reload()
  await expect(page.getByLabel('Название программы')).toHaveValue('Моя сила')
  const again = page.getByRole('region', {name: 'День 1: Жим и присед'}).locator('ol.planeditor-items > li')
  await expect(again).toHaveCount(3)
  await expect(again.nth(1)).toContainText('Жим штанги лёжа')
  await expect(again.nth(1).getByLabel('Повторы')).toHaveValue('4–6')
  await expect(numberField(again.nth(1), 'Подходы')).toHaveText('5')
  await expect(again.nth(0).getByText('Суперсет со следующим')).toBeVisible()
  await expect(page.getByRole('region', {name: 'Сохранение программы'})).toHaveCount(0)        // несохранённых правок нет
})

test('несохранённые правки: уход через нижнюю навигацию спрашивает, «Остаться» ничего не теряет', async ({page, server, signedIn}) => {
  const user = await signedIn(seedPlan)
  await openTab(page, 'Программы')
  await page.getByRole('button', {name: /Верх \/ Ноги \/ Верх.*Открыть редактор/}).click()
  await page.getByLabel('Название программы').fill('Переименованная')
  await expect(page.getByText('Есть несохранённые изменения')).toBeVisible()

  await openTab(page, 'Сегодня')
  const ask = page.getByRole('dialog', {name: 'Сохранить изменения?'})
  await expect(ask).toBeVisible()
  await ask.getByRole('button', {name: 'Остаться'}).click()
  await expect(ask).toBeHidden()
  await expect(page).toHaveURL(/#\/plans\/base$/)
  await expect(page.getByLabel('Название программы')).toHaveValue('Переименованная')

  // Кнопка «назад» на экране спрашивает так же.
  await page.getByRole('button', {name: 'Программы', exact: true}).first().click()
  await expect(ask).toBeVisible()
  await ask.getByRole('button', {name: 'Не сохранять'}).click()
  await expect(page).toHaveURL(/#\/plans$/)
  await expect(page.getByRole('button', {name: /Верх \/ Ноги \/ Верх.*Открыть редактор/})).toBeVisible()
  await synced(page)
  expect((server.get(user.id, 'plan', 'base')!.data as PlanData).name).toBe(PLAN.name)

  // «Сохранить и выйти» сохраняет и уводит туда, куда шли.
  await page.getByRole('button', {name: /Верх \/ Ноги \/ Верх.*Открыть редактор/}).click()
  await page.getByLabel('Название программы').fill('Сплит на три дня')
  await openTab(page, 'Прогресс')
  await ask.getByRole('button', {name: 'Сохранить и выйти'}).click()
  await expect(page).toHaveURL(/#\/progress$/)
  await synced(page)
  expect((server.get(user.id, 'plan', 'base')!.data as PlanData).name).toBe('Сплит на три дня')
})

test('системная кнопка «Назад» с несохранёнными правками не теряет их молча', async ({page, signedIn}) => {
  await signedIn(seedPlan)
  await openTab(page, 'Программы')
  await page.getByRole('button', {name: /Верх \/ Ноги \/ Верх.*Открыть редактор/}).click()
  await page.getByLabel('Название программы').fill('Черновик названия')
  await expect(page.getByText('Есть несохранённые изменения')).toBeVisible()
  await page.goBack()
  const ask = page.getByRole('dialog', {name: 'Сохранить изменения?'})
  await expect(ask).toBeVisible()
  await ask.getByRole('button', {name: 'Остаться'}).click()
  await expect(page).toHaveURL(/#\/plans\/base$/)
  await expect(page.getByLabel('Название программы')).toHaveValue('Черновик названия')
})

test('правка программы оставляет прежнюю версию, её можно восстановить копией', async ({page, server, signedIn}) => {
  const user = await signedIn(seedPlan)
  await openTab(page, 'Программы')
  await page.getByRole('button', {name: /Верх \/ Ноги \/ Верх.*Открыть редактор/}).click()
  const day1 = page.getByRole('region', {name: 'День 1: Верх A'})
  await expect(day1.locator('ol.planeditor-items > li')).toHaveCount(4)
  await day1.getByRole('button', {name: 'Убрать «Разгибание рук на блоке» из дня'}).click()
  await expect(day1.locator('ol.planeditor-items > li')).toHaveCount(3)
  await page.getByRole('region', {name: 'Сохранение программы'}).getByRole('button', {name: 'Сохранить'}).click()
  await expect(page.getByText(/Программа сохранена/)).toBeVisible()
  await synced(page)
  const current = server.get(user.id, 'plan', 'base')!.data as PlanData
  expect(current.days[0].items).toHaveLength(3)
  expect(current.revision).toBe(2)
  const archived = plansOn(server, user.id).filter(plan => plan.versionOf === 'base')
  expect(archived).toHaveLength(1)
  expect(archived[0].days[0].items).toHaveLength(4)

  const versions = page.getByRole('button', {name: /История версий/})
  await expect(versions).toContainText('1 прежняя версия')
  await versions.click()
  await expect(page.getByText(/Версия 1 · до 29 декабря/)).toBeVisible()
  await page.getByRole('button', {name: 'Восстановить как копию'}).click()
  await expect(page.getByText('Версия восстановлена отдельной программой')).toBeVisible()
  await synced(page)
  const copy = plansOn(server, user.id).find(plan => plan.name === 'Верх / Ноги / Верх · версия 1')!
  expect(copy).toBeTruthy()
  expect(copy.versionOf).toBeUndefined()
  expect(copy.days[0].items.map(item => item.name)).toEqual(PLAN.days[0].items.map(item => item.name))
  expect(copy.days[0].id).not.toBe('d0')                              // копия не делит идентификаторы с исходной

  // Копия видна в списке программ рядом с исходной.
  await page.getByRole('button', {name: 'Программы', exact: true}).first().click()
  const mine = page.getByRole('region', {name: 'Мои программы'})
  await expect(mine.locator('ul.list > li')).toHaveCount(2)
  await expect(mine.getByRole('button', {name: /версия 1.*Открыть редактор/})).toBeVisible()
})

test('дублирование и удаление программы: история тренировок остаётся', async ({page, server, signedIn}) => {
  const user = await signedIn(seedDiary)
  await openTab(page, 'Программы')
  await page.getByRole('button', {name: 'Действия с программой «Верх / Ноги / Верх»'}).click()
  await page.getByRole('dialog', {name: 'Верх / Ноги / Верх'}).getByRole('button', {name: /Дублировать/}).click()
  await expect(page.getByRole('heading', {name: 'Копия программы'})).toBeVisible()
  await expect(page.getByLabel('Название программы')).toHaveValue('Верх / Ноги / Верх · копия')
  await page.getByRole('region', {name: 'Сохранение программы'}).getByRole('button', {name: 'Сохранить'}).click()
  await expect(page).toHaveURL(/#\/plans\/(?!new)[\w-]+$/)
  await synced(page)
  let plans = plansOn(server, user.id).filter(plan => !plan.versionOf)
  expect(plans.map(plan => plan.name).sort()).toEqual(['Верх / Ноги / Верх', 'Верх / Ноги / Верх · копия'])
  const copy = plans.find(plan => plan.name.endsWith('копия'))!
  expect(copy.days.map(day => day.items.map(item => item.name))).toEqual(PLAN.days.map(day => day.items.map(item => item.name)))
  expect(prefOn<{activePlan?: string}>(server, user.id, 'training').activePlan).toBe('base')   // копия не перехватывает активность

  await page.getByRole('button', {name: 'Программы', exact: true}).first().click()
  await expect(page).toHaveURL(/#\/plans$/)
  await page.getByRole('button', {name: 'Действия с программой «Верх / Ноги / Верх»'}).click()
  await page.getByRole('dialog', {name: 'Верх / Ноги / Верх'}).getByRole('button', {name: /Удалить программу/}).click()
  const confirm = page.getByRole('dialog', {name: 'Удалить программу?'})
  await expect(confirm).toContainText('Тренировки по ней (36) останутся в истории')
  await confirm.getByRole('button', {name: 'Удалить программу'}).click()
  await expect(page.getByRole('region', {name: 'Мои программы'}).locator('ul.list > li')).toHaveCount(1)
  await synced(page)
  plans = plansOn(server, user.id).filter(plan => !plan.versionOf)
  expect(plans.map(plan => plan.name)).toEqual(['Верх / Ноги / Верх · копия'])
  expect(server.get(user.id, 'plan', 'base')!.data).toBeNull()
  expect(workoutsOn(server, user.id)).toHaveLength(36)
  expect((await localRecords(page, user.id, 'workout')).length).toBe(36)

  // История на месте, тренировки удалённой программы открываются.
  await openTab(page, 'Прогресс')
  await page.getByRole('button', {name: /История тренировок/}).click()
  await expect(page.getByRole('region', {name: 'Итого по списку'}).or(page.getByLabel('Итого по списку')).first()).toContainText('36')
})
