// Карточка итога тренировки 1080×1350 для сохранения и отправки. Рисуется на canvas в языке «Блины»:
// меловой фон, тёмные чернила, цвета дисков; числа — Sofia Sans Condensed, текст — Golos Text.

export type ShareData = {
  name: string
  /** Дата словами: «29 декабря». */
  date: string
  volume: number
  sets: number
  minutes: number
  /** Сравнение с прошлой такой же тренировкой, готовой строкой. */
  delta?: string
  exercises: {name: string; result: string; record?: boolean}[]
  records: number
}

const W = 1080, H = 1350, M = 80
const C = {bg: '#ECEEEA', ink: '#13171A', ink2: '#48515A', ink3: '#6B747C', line: '#D2D7D0', gold: '#9A6B00', goldFill: '#EBB410', goldSoft: '#FBF0CC'}
const PLATES = ['#D4372E', '#2757D6', '#EBB410', '#2C9A56']
const NUM = '"Sofia Sans Condensed", "Arial Narrow", sans-serif'
const TEXT = '"Golos Text", system-ui, sans-serif'
const nf = new Intl.NumberFormat('ru-RU', {maximumFractionDigits: 0})
const nf1 = new Intl.NumberFormat('ru-RU', {maximumFractionDigits: 1})

function plural(n: number, one: string, few: string, many: string) {
  const a = Math.abs(n) % 100, b = a % 10
  return a > 10 && a < 20 ? many : b === 1 ? one : b >= 2 && b <= 4 ? few : many
}

/** Ждёт фирменные шрифты: без них canvas молча нарисует системным. */
async function fonts() {
  if (!document.fonts) return
  try {
    await Promise.all([
      document.fonts.load(`800 200px ${NUM}`, '0123456789 кг'), document.fonts.load(`700 80px ${NUM}`, 'Тренировка 0'),
      document.fonts.load(`500 34px ${TEXT}`, 'Тренировка'), document.fonts.load(`600 34px ${TEXT}`, 'Тренировка'),
    ])
    await document.fonts.ready
  } catch { /* нарисуем запасным шрифтом */ }
}

export async function renderShareCard(data: ShareData): Promise<Blob> {
  await fonts()
  const canvas = document.createElement('canvas')
  canvas.width = W; canvas.height = H
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Не удалось создать холст')

  const text = (value: string, x: number, y: number, font: string, color: string, align: CanvasTextAlign = 'left') => {
    ctx.font = font; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'alphabetic'
    ctx.fillText(value, x, y)
  }
  const width = (value: string, font: string) => { ctx.font = font; return ctx.measureText(value).width }
  const fit = (value: string, font: string, max: number) => {
    if (width(value, font) <= max) return value
    let cut = value
    while (cut.length > 1 && width(cut.trimEnd() + '…', font) > max) cut = cut.slice(0, -1)
    return cut.trimEnd() + '…'
  }
  const rect = (x: number, y: number, w: number, h: number, r: number, color: string) => {
    ctx.fillStyle = color; ctx.beginPath()
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h)
    ctx.fill()
  }
  const rule = (y: number) => rect(M, y, W - M * 2, 2, 0, C.line)

  rect(0, 0, W, H, 0, C.bg)

  // Знак: стопка дисков и название.
  const heights = [84, 72, 58, 44]
  PLATES.forEach((color, i) => rect(M + i * 26, 76 + (84 - heights[i]) / 2, 20, heights[i], 6, color))
  text('GYM', M + 122, 144, `800 76px ${NUM}`, C.ink)
  text(data.date, W - M, 138, `500 36px ${TEXT}`, C.ink2, 'right')

  // Название — до двух строк.
  const nameFont = `700 84px ${NUM}`
  const lines: string[] = []
  for (const word of data.name.trim().split(/\s+/)) {
    const last = lines[lines.length - 1]
    if (last !== undefined && width(last + ' ' + word, nameFont) <= W - M * 2) lines[lines.length - 1] = last + ' ' + word
    else lines.push(word)
  }
  const shown = lines.slice(0, 2)
  if (lines.length > 2) shown[1] = shown[1] + ' ' + lines.slice(2).join(' ')
  shown.forEach((line, i) => text(fit(line, nameFont, W - M * 2), M, 300 + i * 88, nameFont, C.ink))
  let y = 300 + (shown.length - 1) * 88

  // Главное число: тоннаж; если веса не было — подходы.
  const heavy = data.volume > 0
  const [hero, unit] = heavy ? (data.volume >= 10000 ? [nf1.format(data.volume / 1000), 'т'] : [nf.format(data.volume), 'кг'])
    : [nf.format(data.sets), plural(data.sets, 'подход', 'подхода', 'подходов')]
  const heroFont = `800 300px ${NUM}`
  y += 290
  text(hero, M - 8, y, heroFont, C.ink)
  text(unit, M + width(hero, heroFont) + 12, y, `500 60px ${TEXT}`, C.ink3)
  y += 64
  text(heavy ? 'тоннаж за тренировку' : 'за тренировку', M, y, `500 36px ${TEXT}`, C.ink3)
  if (data.delta) text(data.delta, W - M, y, `600 36px ${TEXT}`, C.ink2, 'right')

  // Три показателя с разделителями.
  y += 56; rule(y)
  const stats: [string, string][] = [
    [nf.format(data.sets), plural(data.sets, 'подход', 'подхода', 'подходов')],
    [data.minutes ? nf.format(data.minutes) : '—', 'минут'],
    [nf.format(data.exercises.length), plural(data.exercises.length, 'упражнение', 'упражнения', 'упражнений')],
  ]
  const column = (W - M * 2) / 3
  stats.forEach(([value, label], i) => {
    const x = M + i * column + (i ? 32 : 0)
    if (i) rect(M + i * column, y + 34, 2, 112, 0, C.line)
    text(value, x, y + 116, `700 104px ${NUM}`, C.ink)
    text(label, x, y + 160, `500 30px ${TEXT}`, C.ink3)
  })
  y += 196; rule(y)

  // Упражнения: сколько помещается до подвала.
  const row = 68, room = Math.max(0, Math.floor((H - 130 - y - 20) / row))
  const more = data.exercises.length > room
  const list = data.exercises.slice(0, more ? Math.max(0, room - 1) : room)
  const resultFont = `600 46px ${NUM}`, itemFont = `500 34px ${TEXT}`
  list.forEach((exercise, i) => {
    const base = y + 56 + i * row
    const right = width(exercise.result, resultFont)
    if (exercise.record) rect(W - M - right - 20, base - 44, right + 40, 58, 12, C.goldSoft)
    text(exercise.result, W - M, base, resultFont, exercise.record ? C.gold : C.ink, 'right')
    text(fit(exercise.name, itemFont, W - M * 2 - right - 60), M, base - 2, itemFont, C.ink2)
  })
  if (more) text(`и ещё ${data.exercises.length - list.length}`, M, y + 56 + list.length * row - 2, itemFont, C.ink3)

  // Подвал: полоса цветов дисков и рекорды.
  const stripe = (W - M * 2 - 3 * 8) / 4
  PLATES.forEach((color, i) => rect(M + i * (stripe + 8), H - 96, stripe, 14, 7, color))
  if (data.records) {
    const label = `${nf.format(data.records)} ${plural(data.records, 'рекорд', 'рекорда', 'рекордов')}`
    const font = `600 32px ${TEXT}`, w = width(label, font)
    rect(W - M - w - 76, H - 172, w + 76, 56, 28, C.goldSoft)
    ctx.fillStyle = C.goldFill; ctx.beginPath(); ctx.arc(W - M - w - 46, H - 144, 10, 0, Math.PI * 2); ctx.fill()
    text(label, W - M - 22, H - 133, font, C.gold, 'right')
  }

  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Не удалось собрать картинку')), 'image/png'))
}

/** Отправляет картинку через системное меню «Поделиться», а где его нет — скачивает. Возвращает способ. */
export async function shareOrDownload(blob: Blob, filename: string, title: string): Promise<'shared' | 'saved' | 'cancelled'> {
  const file = new File([blob], filename, {type: 'image/png'})
  if (typeof navigator.share === 'function' && navigator.canShare?.({files: [file]})) {
    try { await navigator.share({files: [file], title}); return 'shared' } catch (error) {
      if ((error as DOMException)?.name === 'AbortError') return 'cancelled'
      // системное меню не сработало — сохраняем файлом
    }
  }
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(link.href), 60000)
  return 'saved'
}
