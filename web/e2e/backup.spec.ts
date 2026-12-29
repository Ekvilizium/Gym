// Резервная копия: экспорт JSON и CSV, восстановление в новый аккаунт, импорт прежних форматов,
// режимы «добавить» и «заменить», отказ на чужих и повреждённых файлах.
import {readFileSync} from 'node:fs'
import type {Page} from '@playwright/test'
import {DAYS, seedDiary, seedPlan} from './data'
import {expect, synced, test} from './fixtures'
import {countKinds, downloadText, fixture, localAll, localOne, open, png, remote, sorted, switchAccount} from './helpers-account'
import type {FakeServer} from './server'

type Item = {kind: string; id: string; data: any}
const serverAll = (server: FakeServer, account: string): Item[] =>
  [...server.rows(account).values()].filter(row => row.data !== null).map(({kind, id, data}) => ({kind, id, data}))
const restore = (page: Page) => page.getByRole('region', {name: 'Восстановить из файла'})
const choose = async (page: Page, file: string | {name: string; mimeType: string; buffer: Buffer}) => {
  await restore(page).locator('input[type=file]').setInputFiles(typeof file === 'string' ? fixture(file) : file)
}
const preview = (page: Page) => page.getByRole('dialog', {name: 'Восстановление из файла'})
/** Главная кнопка предпросмотра (в подвале листа): её подпись зависит от режима. */
const apply = (page: Page) => preview(page).locator('.sheet-foot').getByRole('button')
const kindRow = (page: Page, label: string) => preview(page).getByRole('listitem').filter({hasText: label})
const exportFull = async (page: Page) => {
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', {name: 'Скачать полную копию'}).click()])
  return {name: download.suggestedFilename(), text: await downloadText(download)}
}
const LEGACY = {plan: 3, workout: 15, body: 6, day: 4, exercise: 2, pref: 6}

test('полная копия содержит все записи дневника в формате gym-next-v4', async ({page, signedIn}) => {
  const user = await signedIn(seedDiary)
  await open(page, '/backup')
  const section = page.getByRole('region', {name: 'Скачать копию'})
  await expect(section.locator('.stat').filter({hasText: 'тренировок'})).toContainText('36')
  await expect(section.locator('.stat').filter({hasText: 'замеров'})).toContainText('12')
  const {name, text} = await exportFull(page)
  expect(name).toBe('gym-backup-2026-12-29.json')
  const file = JSON.parse(text)
  expect(file.format).toBe('gym-next-v4')
  expect(file.version).toBe('30.0.0')
  expect(file.account).toBe('alex@example.com')
  expect(Number.isFinite(Date.parse(file.created))).toBe(true)
  expect(file.photos).toBeUndefined()
  const local = await localAll(page, user.id)
  expect(sorted(file.records)).toEqual(sorted(local))
  expect(countKinds(file.records)).toEqual({workout: 36, plan: 1, body: 12, pref: 3, day: 1})
  expect(file.records.every((record: Item) => Object.keys(record).sort().join() === 'data,id,kind')).toBe(true)   // служебные поля не утекают
})

test('копия с фотографиями несёт сами файлы', async ({page, signedIn}) => {
  await signedIn(seedPlan)
  await open(page, '/photos')
  await page.locator('input[type=file]').setInputFiles({name: 'front.png', mimeType: 'image/png', buffer: png(400, 600)})
  await expect(page.getByRole('button', {name: /Открыть фото/})).toHaveCount(1)
  await synced(page)
  await open(page, '/backup')
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', {name: 'Скачать с фотографиями'}).click()])
  expect(download.suggestedFilename()).toBe('gym-backup-2026-12-29-photos.json')
  const file = JSON.parse(await downloadText(download))
  const photo = file.records.find((record: Item) => record.kind === 'photo')
  expect(file.photos).toHaveLength(1)
  expect(file.photos[0].mediaId).toBe(photo.data.mediaId)
  expect(file.photos[0].data).toMatch(/^data:image\/jpeg;base64,\/9j\//)
  expect(Buffer.from(file.photos[0].data.split(',')[1], 'base64').length).toBeGreaterThan(1000)
})

test('CSV: BOM, точка с запятой, десятичная запятая и строка на каждый подход', async ({page, signedIn}) => {
  await signedIn((server, account) => {
    seedDiary(server, account)
    // Название с разделителем и «формулой», дробный вес, невыполненный подход, тренировка в корзине и незавершённая.
    server.put(account, 'workout', 'tricky', {date: '2026-12-28', name: '=Грудь; "тяжёлая"', finished: true, startedAt: 1, items: [
      {id: 'i1', exerciseId: 'Barbell_Bench_Press_-_Medium_Grip', name: 'Жим штанги лёжа', reps: '6–8', sets: [
        {done: true, kind: 'warmup', weight: 40, reps: 10}, {done: true, weight: 82.5, reps: 6, rir: 1}, {done: false, weight: 82.5, reps: 6}]},
      {id: 'i2', exerciseId: 'Plank', name: 'Планка', reps: '60 с', mode: 'time', sets: [{done: true, seconds: 61.5}]}]})
    server.put(account, 'workout', 'trashed', {date: '2026-12-27', name: 'В корзине', finished: true, trashedAt: 5, items: [{id: 'i', exerciseId: 'x', name: 'X', reps: '1', sets: [{done: true, weight: 1, reps: 1}]}]})
  })
  await open(page, '/backup')
  const csv = page.getByRole('region', {name: 'Экспорт в CSV'})
  const [workouts] = await Promise.all([page.waitForEvent('download'), csv.getByRole('button', {name: /Тренировки/}).click()])
  expect(workouts.suggestedFilename()).toBe('gym-workouts-2026-12-29.csv')
  const raw = readFileSync(await workouts.path())
  expect([...raw.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf])                                    // BOM — Excel понимает кириллицу
  const lines = raw.toString('utf8').slice(1).split('\r\n')
  expect(lines.pop()).toBe('')
  expect(lines[0]).toBe('Дата;Тренировка;Упражнение;Подход;Тип;Вес, кг;Повторы;RIR;Время, с;Дистанция')
  const seeded = 12 * DAYS.reduce((sum, d) => sum + d.list.reduce((n, line) => n + line[1], 0), 0)
  expect(lines).toHaveLength(1 + seeded + 3)                                                      // три выполненных подхода из «хитрой» тренировки
  expect(lines.slice(1).every(line => /^\d{2}\.\d{2}\.\d{4};/.test(line))).toBe(true)
  expect(lines.some(line => line.includes('В корзине'))).toBe(false)
  const tricky = lines.filter(line => line.startsWith('28.12.2026;'))
  expect(tricky).toEqual([
    `28.12.2026;"'=Грудь; ""тяжёлая""";Жим штанги лёжа;1;разминка;40;10;;;`,
    `28.12.2026;"'=Грудь; ""тяжёлая""";Жим штанги лёжа;2;рабочий;82,5;6;1;;`,
    `28.12.2026;"'=Грудь; ""тяжёлая""";Планка;1;рабочий;;;;61,5;`,
  ])
  expect(lines[1]).toMatch(/^\d{2}\.10\.2026;Верх A;Жим штанги лёжа;1;рабочий;\d+(,\d+)?;\d+;2;;$/)  // от старых к новым

  const [body] = await Promise.all([page.waitForEvent('download'), csv.getByRole('button', {name: /Замеры тела/}).click()])
  const rows = (await downloadText(body)).slice(1).trimEnd().split('\r\n')
  expect(rows[0]).toBe('Дата;Вес, кг;Грудь, см;Талия, см;Бёдра, см;Бицепс, см;Бедро, см;Икра, см')
  expect(rows).toHaveLength(13)
  expect(rows[2]).toBe('17.10.2026;83,7;104,2;87,7;;;;')
  expect(rows.slice(1).map(row => row.slice(11)).join('\n')).not.toMatch(/\./)                                           // ни одной десятичной точки
})

test('полная копия восстанавливается в новом пустом аккаунте без потерь', async ({page, server, context, signedIn}) => {
  const first = await signedIn(seedDiary)
  await open(page, '/backup')
  const {text} = await exportFull(page)
  const original = sorted(await localAll(page, first.id))

  const second = await switchAccount(page, context, server, 'maria@example.com')
  expect(await localAll(page, second.id)).toHaveLength(0)
  await open(page, '/backup')
  await choose(page, {name: 'gym-backup-2026-12-29.json', mimeType: 'application/json', buffer: Buffer.from(text)})
  await expect(preview(page)).toContainText('формат: Gym Next')
  await expect(kindRow(page, 'Тренировки')).toContainText('36')
  await expect(preview(page).getByRole('status')).toContainText('Будет добавлено: 53')
  expect(await localAll(page, second.id)).toHaveLength(0)                                          // предпросмотр ничего не пишет
  await apply(page).click()
  await expect(restore(page).getByRole('status')).toContainText('Импорт завершён. Добавлено: 53, без изменений: 0')
  expect(sorted(await localAll(page, second.id))).toEqual(original)
  await synced(page)
  expect(sorted(serverAll(server, second.id))).toEqual(original)
  expect(sorted(serverAll(server, first.id))).toEqual(original)                                    // исходный аккаунт не тронут
  // Дневник действительно ожил: программа активна, тренировки видны.
  await open(page, '/')
  await expect(page.getByRole('region', {name: 'Тренировка дня'}).getByRole('button', {name: 'Начать тренировку'})).toBeVisible()
  await open(page, '/history')
  await expect(page.getByText('Верх A').first()).toBeVisible()
})

test('полная копия Gym 29: предпросмотр, все разделы на месте, активная программа сохранена', async ({page, server, signedIn}) => {
  const user = await signedIn()
  await open(page, '/backup')
  await choose(page, 'gym-full-v1.json')
  const sheet = preview(page)
  await expect(sheet).toContainText('формат: Gym 29 (полная копия)')
  for (const [label, total] of [['Тренировки', 15], ['Программы', 3], ['Свои упражнения', 2], ['Замеры', 6], ['Настройки', 6], ['Питание и самочувствие', 4]] as const)
    await expect(kindRow(page, label).locator('b')).toHaveText(String(total))
  await expect(sheet).toContainText('Фото из прежней версии: 2')
  await expect(sheet.getByRole('status')).toContainText('Будет добавлено: 36, без изменений: 0')
  // До подтверждения дневник не меняется.
  expect(await localAll(page, user.id)).toHaveLength(0)
  await apply(page).click()
  await expect(restore(page).getByRole('status')).toContainText('Импорт завершён. Добавлено: 36, без изменений: 0. Фото перенесено: 2.', {timeout: 20_000})

  const all = await localAll(page, user.id)
  expect(countKinds(all)).toEqual({...LEGACY, photo: 2})
  const data = (kind: string, id: string) => all.find(record => record.kind === kind && record.id === id)?.data as any
  // Активная программа прежняя.
  expect(data('pref', 'training')).toMatchObject({activePlan: 'ppl', rest: 120, mode: 'cycle', goal: 4, signal: false, auto: true, start: '2026-11-30'})
  expect(data('plan', 'ppl').name).toBe('Тяни-толкай')
  expect(data('plan', 'ppl').days.map((d: any) => [d.id, d.weekday, d.items.length])).toEqual([['push', 1, 4], ['pull', 3, 3], ['legs', 5, 3]])
  expect(data('plan', 'ppl').days[0].items[1]).toMatchObject({name: 'Жим гантелей на наклонной скамье', sets: 3, reps: '8–12', superset: 'A'})
  expect(all.filter(record => record.kind === 'plan' && (record.data as any).versionOf === 'ppl')).toHaveLength(1)
  // Подходы: разминка, дроп-сет, до отказа, время, кардио.
  const workouts = all.filter(record => record.kind === 'workout').map(record => record.data as any)
  const push = workouts.find(w => w.date === '2026-12-21' && w.name === 'Жим')
  expect(push).toMatchObject({finished: true, planId: 'ppl', dayId: 'push', gym: 'Зал у дома', phase: 'Объём 100%'})
  expect(push.items[0].sets).toEqual([
    {done: true, kind: 'warmup', weight: 40, reps: 10}, {done: true, kind: 'warmup', weight: 60, reps: 5},
    {done: true, weight: 87.5, reps: 8, rir: 2, at: push.startedAt + 600000}, {done: true, weight: 87.5, reps: 7, rir: 1}, {done: true, weight: 87.5, reps: 6, rir: 0},
    {done: true, kind: 'drop', weight: 62.5, reps: 10}])
  expect(push.items[1].sets[2]).toEqual({done: true, kind: 'failure', weight: 28, reps: 9})
  expect(push.items[2].sets[2]).toEqual({done: false, weight: 32.5})
  expect(push.items[3]).toMatchObject({name: 'Планка', mode: 'time'})
  expect(push.items[3].sets).toEqual([{done: true, seconds: 60}, {done: true, seconds: 55}, {done: false}])
  const legs = workouts.find(w => w.date === '2026-12-18')
  expect(legs.items[2]).toMatchObject({name: 'Бег на дорожке', mode: 'cardio'})
  expect(legs.items[2].sets).toEqual([{done: true, seconds: 1260, distance: 3.4, resistance: 6, incline: 1.5, pulse: 148}])
  // Своё упражнение связано со своими подходами и пунктом программы.
  const pull = workouts.find(w => w.date === '2026-12-23')
  expect(pull.items[1]).toMatchObject({name: 'Тяга к поясу в тренажёре Hammer', exerciseId: 'custom-hammer-row'})
  expect(data('plan', 'ppl').days[1].items[1].exerciseId).toBe('custom-hammer-row')
  expect(pull.items[0].exerciseId).toBe('Close-Grip_Front_Lat_Pulldown')                         // каталожное — по каталогу
  expect(workouts.filter(w => w.trashedAt)).toHaveLength(1)
  expect(workouts.filter(w => !w.finished)).toHaveLength(1)
  expect(workouts.find(w => w.source === 'free')).toMatchObject({date: '2026-12-19', name: 'Свободная тренировка'})
  // Вес и замеры сведены в одну запись на дату.
  expect(data('body', '2026-11-01')).toEqual({date: '2026-11-01', weight: 84.2, chest: 104, waist: 88.5, hips: 98, arm: 37.5, thigh: 58, calf: 38})
  expect(data('body', '2026-12-15')).toEqual({date: '2026-12-15', weight: 82.4, chest: 104.5, waist: 87, arm: 38})
  expect(data('body', '2026-12-20')).toEqual({date: '2026-12-20', waist: 86.5})
  // Питание, вода, самочувствие.
  expect(data('day', '2026-12-28')).toEqual({date: '2026-12-28', water: 1250, check: [3, 4, 2], food: [
    {id: 'f-3', name: 'Творог 5%, 200 г', meal: 'Ужин', k: 242, p: 34.4, f: 10, c: 3.6}, {id: 'f-4', name: 'Кофе'}]})
  expect(data('day', '2026-12-26')).toEqual({date: '2026-12-26', water: 750})
  expect(data('pref', 'nutrition')).toEqual({k: 2500, p: 160, f: 80, c: 280})
  // Свои упражнения, залы, календарь, профиль, тема.
  expect(data('exercise', 'custom-hammer-row')).toEqual({name: 'Тяга к поясу в тренажёре Hammer', primary: 'Спина', secondary: ['Бицепс', 'Предплечья'], equipment: 'machine', mode: 'strength'})
  expect(data('pref', 'gyms').current).toBe(1)
  expect(data('pref', 'gyms').list.map((gym: any) => [gym.name, gym.bar])).toEqual([['Большой зал', 20], ['Зал у дома', 15]])
  expect(data('pref', 'gyms').list[1]).toMatchObject({plates: [20, 10, 5, 2.5], excluded: 'смит, гакк', machines: {'Жим ногами': 'Тренажёр №4'}})
  expect(data('pref', 'calendar').planned).toEqual({'2026-12-30': [{plan: 'ppl', day: 'pull'}], '2027-01-02': [{plan: 'ppl', day: 'legs'}, {plan: 'base', day: 'd0'}]})
  expect(data('pref', 'profile')).toEqual({name: 'Дима', goal: 'Жим 100 кг к лету', height: 181})
  expect(data('pref', 'appearance')).toEqual({theme: 'dark'})
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  // Фото стали записями галереи со своими датами.
  expect(all.filter(record => record.kind === 'photo').map(record => (record.data as any).date).sort()).toEqual(['2026-11-01', '2026-12-15'])

  // Всё дошло до сервера, включая файлы фото.
  await synced(page)
  expect(countKinds(serverAll(server, user.id))).toEqual({...LEGACY, photo: 2})
  expect(server.media.size).toBe(2)
  // На экране программ активна прежняя программа.
  await open(page, '/plans')
  await expect(page.getByRole('button', {name: /^Тяни-толкай\s*активная.*Открыть редактор/})).toBeVisible()
  await open(page, '/photos')
  await expect(page.getByRole('button', {name: /Открыть фото/})).toHaveCount(2)
})

test('повторный импорт того же файла ничего не задваивает', async ({page, server, signedIn}) => {
  const user = await signedIn()
  await open(page, '/backup')
  await choose(page, 'gym-full-v1.json')
  await apply(page).click()
  await expect(restore(page).getByRole('status')).toContainText('Импорт завершён', {timeout: 20_000})
  await synced(page)
  const before = sorted(await localAll(page, user.id))

  await choose(page, 'gym-full-v1.json')
  const sheet = preview(page)
  await expect(sheet.locator('.stat').filter({hasText: 'новых'})).toContainText('0')
  await expect(sheet.locator('.stat').filter({hasText: 'уже есть'})).toContainText('36')
  await expect(sheet).toContainText('из них уже перенесено 2')
  await expect(apply(page)).toHaveText('Всё уже есть в дневнике')
  await expect(apply(page)).toBeDisabled()
  // И в режиме замены менять нечего.
  await sheet.getByRole('group', {name: 'Режим импорта'}).getByRole('button', {name: 'Заменить совпадающие'}).click()
  await expect(sheet.getByRole('button', {name: 'Всё уже есть в дневнике'})).toBeDisabled()
  await sheet.getByRole('button', {name: 'Закрыть'}).click()
  expect(sorted(await localAll(page, user.id))).toEqual(before)
  expect(countKinds(serverAll(server, user.id))).toEqual({...LEGACY, photo: 2})
  expect(server.media.size).toBe(2)
})

test('дневник версии 3 без обёртки и плоский формат версии 2 тоже читаются', async ({page, signedIn}) => {
  const user = await signedIn()
  await open(page, '/backup')
  await choose(page, 'gym-v3.json')
  await expect(preview(page)).toContainText('формат: Gym 29')
  await expect(preview(page)).not.toContainText('полная копия')
  await apply(page).click()
  await expect(restore(page).getByRole('status')).toContainText('Импорт завершён. Добавлено: 36')
  expect(countKinds(await localAll(page, user.id))).toEqual(LEGACY)
  expect((await localOne(page, user.id, 'pref', 'training'))!.activePlan).toBe('ppl')

  await choose(page, 'gym-v2.json')
  await expect(preview(page)).toContainText('формат: Gym 2')
  await expect(kindRow(page, 'Тренировки').locator('b')).toHaveText('2')
  await apply(page).click()
  await expect(restore(page).getByRole('status')).toContainText('Импорт завершён')
  const all = await localAll(page, user.id)
  const old = all.filter(record => record.kind === 'workout' && (record.data as any).date.startsWith('2025-03')).map(record => record.data as any)
  expect(old).toHaveLength(2)
  expect(old.find(w => w.date === '2025-03-01').items[0]).toMatchObject({name: 'Жим штанги лёжа', sets: [{done: true, weight: 60, reps: 8}, {done: true, weight: 62.5, reps: 7}]})
  expect((await localOne(page, user.id, 'body', '2025-03-01'))).toEqual({date: '2025-03-01', weight: 85})
  // Активная программа и свои записи не перезаписаны старым файлом.
  expect((await localOne(page, user.id, 'pref', 'training'))!.activePlan).toBe('ppl')
  expect((await localOne(page, user.id, 'plan', 'base'))!.name).toBe('Фулбоди дома')
})

test('«добавить недостающее» не трогает своё, «заменить» сначала отдаёт копию до импорта', async ({page, server, signedIn}) => {
  const user = await signedIn((fake, account) => {
    seedPlan(fake, account)                                                                        // своя программа base и настройки
    fake.put(account, 'body', '2026-12-15', {date: '2026-12-15', weight: 90})
    fake.put(account, 'pref', 'profile', {name: 'Алекс'})
  })
  const own = (await localOne(page, user.id, 'plan', 'base'))!
  await open(page, '/backup')
  await choose(page, 'gym-v3.json')
  const sheet = preview(page)
  await expect(sheet.locator('.stat').filter({hasText: 'отличаются'})).toContainText('4')
  await expect(sheet.getByRole('group', {name: 'Режим импорта'}).getByRole('button', {name: 'Добавить недостающее'})).toHaveAttribute('aria-pressed', 'true')
  await expect(sheet.getByRole('status')).toContainText('Будет добавлено: 32, дополнено: 3, без изменений: 1')
  await apply(page).click()
  await expect(restore(page).getByRole('status')).toContainText('Импорт завершён. Добавлено: 32, дополнено: 3, без изменений: 1')
  // Своё осталось: вес, имя, программа и активная программа; пустые поля дополнены из файла.
  expect(await localOne(page, user.id, 'body', '2026-12-15')).toEqual({date: '2026-12-15', weight: 90, chest: 104.5, waist: 87, arm: 38})
  expect(await localOne(page, user.id, 'pref', 'profile')).toEqual({name: 'Алекс', goal: 'Жим 100 кг к лету', height: 181})
  expect(await localOne(page, user.id, 'plan', 'base')).toEqual(own)
  expect(await localOne(page, user.id, 'pref', 'training')).toMatchObject({activePlan: 'base', rest: 90, goal: 3, mode: 'cycle'})
  await synced(page)
  expect(remote(server, user.id, 'body', '2026-12-15')!.weight).toBe(90)

  // Замена: прежние версии сначала скачиваются.
  await choose(page, 'gym-v3.json')
  await expect(preview(page).locator('.stat').filter({hasText: 'отличаются'})).toContainText('4')
  await preview(page).getByRole('group', {name: 'Режим импорта'}).getByRole('button', {name: 'Заменить совпадающие'}).click()
  await expect(preview(page)).toContainText('копия до импорта')
  await expect(preview(page).getByRole('status')).toContainText('Будет добавлено: 0, заменено: 4, без изменений: 32')
  await expect(apply(page)).toHaveText('Импортировать с заменой')
  const [download] = await Promise.all([page.waitForEvent('download'), apply(page).click()])
  expect(download.suggestedFilename()).toBe('gym-before-import-2026-12-29.json')
  const before = JSON.parse(await downloadText(download))
  expect(before.format).toBe('gym-next-v4')
  expect(sorted(before.records)).toEqual(sorted([
    {kind: 'plan', id: 'base', data: own},
    {kind: 'body', id: '2026-12-15', data: {date: '2026-12-15', weight: 90, chest: 104.5, waist: 87, arm: 38}},
    {kind: 'pref', id: 'profile', data: {name: 'Алекс', goal: 'Жим 100 кг к лету', height: 181}},
    {kind: 'pref', id: 'training', data: await (async () => before.records.find((record: Item) => record.id === 'training').data)()},
  ]))
  expect(before.records.find((record: Item) => record.id === 'training').data).toMatchObject({activePlan: 'base', rest: 90, goal: 3})
  await expect(restore(page).getByRole('status')).toContainText('Импорт завершён. Добавлено: 0, заменено: 4, без изменений: 32')
  await expect(restore(page).getByRole('button', {name: 'Скачать копию до импорта ещё раз'})).toBeVisible()
  expect((await localOne(page, user.id, 'body', '2026-12-15'))!.weight).toBe(82.4)
  expect((await localOne(page, user.id, 'pref', 'profile'))!.name).toBe('Дима')
  expect((await localOne(page, user.id, 'plan', 'base'))!.name).toBe('Фулбоди дома')
  expect((await localOne(page, user.id, 'pref', 'training'))!.activePlan).toBe('ppl')
  await synced(page)
  expect(remote(server, user.id, 'body', '2026-12-15')!.weight).toBe(82.4)
  // Сама «копия до импорта» — обычная копия: её можно импортировать обратно.
  await choose(page, {name: 'gym-before-import.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(before))})
  await expect(preview(page)).toContainText('формат: Gym Next')
  await expect(preview(page).locator('.stat').filter({hasText: 'отличаются'})).toContainText('4')
})

test.describe('чужие и повреждённые файлы', () => {
  const cases: [string, string, RegExp][] = [
    ['не JSON', 'not-json.json', /Это не файл резервной копии Gym: не удалось прочитать JSON/],
    ['файл другого приложения', 'other-app.json', /Это не файл резервной копии Gym/],
    ['повреждённая копия Gym 29', 'gym-v3-broken.json', /Файл копии повреждён\. Некорректное поле: .*Ничего не импортировано/],
    ['повреждённая копия Gym Next', 'gym-next-v4-broken.json', /Файл копии повреждён\. Запись 3 \(тренировки\): некорректная дата\. Ничего не импортировано/],
  ]
  for (const [title, file, message] of cases) test(`${title} отклоняется с объяснением и ничего не меняет`, async ({page, server, signedIn}) => {
    const user = await signedIn(seedDiary)
    const before = sorted(await localAll(page, user.id))
    const calls = server.syncCalls
    await open(page, '/backup')
    await choose(page, file)
    await expect(restore(page).getByRole('alert')).toContainText(message)
    await expect(page.getByRole('dialog')).toHaveCount(0)                                          // предпросмотр даже не открывается
    expect(sorted(await localAll(page, user.id))).toEqual(before)
    await expect(page.locator('html')).toHaveAttribute('data-sync', 'synced')
    expect(server.syncCalls).toBe(calls)                                                           // на сервер ничего не ушло
    // После ошибки можно выбрать правильный файл.
    await choose(page, 'gym-v2.json')
    await expect(preview(page)).toBeVisible()
    await expect(restore(page).getByRole('alert')).toHaveCount(0)
  })

  test('файл с опасными ключами отклоняется', async ({page, signedIn}) => {
    const user = await signedIn(seedPlan)
    const before = sorted(await localAll(page, user.id))
    await open(page, '/backup')
    const evil = `{"format":"gym-next-v4","version":"30.0.0","created":"2026-12-29T10:00:00.000Z","account":"x","records":[{"kind":"pref","id":"profile","data":{"name":"x","__proto__":{"polluted":true}}}]}`
    await choose(page, {name: 'evil.json', mimeType: 'application/json', buffer: Buffer.from(evil)})
    await expect(restore(page).getByRole('alert')).toContainText('недопустимое поле «__proto__»')
    expect(sorted(await localAll(page, user.id))).toEqual(before)
    expect(await page.evaluate(() => ({} as {polluted?: boolean}).polluted)).toBeUndefined()
  })
})
