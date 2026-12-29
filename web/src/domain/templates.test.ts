import {describe, expect, it} from 'vitest'
import {lookup} from './exerciseDatabase'
import {filterTemplates, planFromTemplate, TEMPLATE_CATEGORIES, TEMPLATE_GOALS, TEMPLATE_SOURCES, TEMPLATES} from './templates'

/** Названия, которых намеренно нет в каталоге (свои упражнения шаблонов). Сейчас таких нет. */
const CUSTOM = new Set<string>()

describe('шаблоны программ', () => {
  it('перенесены все: 24 программы, 12 коротких комплексов и прежняя встроенная', () => {
    expect(TEMPLATES).toHaveLength(37)
    expect(TEMPLATES.filter(t => t.short)).toHaveLength(12)
    expect(TEMPLATES.filter(t => t.category === 'Женские')).toHaveLength(8)
    expect(TEMPLATES.filter(t => t.category === 'Мужские')).toHaveLength(12)
    expect(TEMPLATES.filter(t => t.category === 'Универсальные')).toHaveLength(5)
    expect(TEMPLATES.find(t => t.id === 'base')?.name).toBe('Верх A / Верх B / Ноги')
  })

  it('идентификаторы и названия уникальны, категории и цели известны', () => {
    expect(new Set(TEMPLATES.map(t => t.id)).size).toBe(TEMPLATES.length)
    expect(new Set(TEMPLATES.map(t => t.name)).size).toBe(TEMPLATES.length)
    for (const template of TEMPLATES) {
      expect(TEMPLATE_CATEGORIES).toContain(template.category)
      expect(TEMPLATE_GOALS).toContain(template.goal)
      expect(lookup(template.cover), template.cover).toBeTruthy()
    }
  })

  it('в каждом шаблоне есть дни, в каждом дне — упражнения с подходами и повторами', () => {
    for (const template of TEMPLATES) {
      expect(template.days.length, template.name).toBeGreaterThan(0)
      for (const day of template.days) {
        expect(day.name).toBeTruthy()
        expect(day.items.length, `${template.name} / ${day.name}`).toBeGreaterThan(0)
        for (const item of day.items) {
          expect(item.sets).toBeGreaterThanOrEqual(1)
          expect(item.sets).toBeLessThanOrEqual(30)
          expect(item.reps).toMatch(/^\d+–\d+$/)
        }
      }
    }
  })

  it('каждое упражнение находится в каталоге', () => {
    const missing = [...new Set(TEMPLATES.flatMap(t => t.days.flatMap(d => d.items.map(i => i.name))))]
      .filter(name => !lookup(name) && !CUSTOM.has(name))
    expect(missing).toEqual([])
  })

  it('расписание: дни недели не повторяются, короткие комплексы без привязки', () => {
    for (const template of TEMPLATES) {
      const weekdays = template.days.map(d => d.weekday)
      if (template.short) expect(weekdays).toEqual([undefined])
      else {
        expect(weekdays.every(w => w != null && w >= 0 && w <= 6), template.name).toBe(true)
        expect(new Set(weekdays).size).toBe(weekdays.length)
      }
    }
  })

  it('правила повторов: силовые начинают с 5–6, пресс — 12–15, новичкам два подхода', () => {
    const strength = TEMPLATES.find(t => t.id === 'm-strength-3')!
    expect(strength.days[0].items.map(i => i.reps)).toEqual(['5–6', '5–6', '10–15', '10–15', '10–15', '12–15'])
    expect(strength.days[0].items.every(i => i.sets === 2)).toBe(true)
    const split = TEMPLATES.find(t => t.id === 'm-ppl-3')!
    expect(split.days[0].items.map(i => i.reps)).toEqual(['8–10', '8–10', '10–15', '10–15', '10–15'])
    expect(split.days[0].items.every(i => i.sets === 3)).toBe(true)
    expect(split.days.map(d => d.weekday)).toEqual([1, 3, 5])
  })

  it('фильтры по категории и цели', () => {
    expect(filterTemplates('', '')).toHaveLength(TEMPLATES.length)
    expect(filterTemplates('Женские', 'Ягодицы').map(t => t.id)).toEqual(['w-glutes-3', 'w-glutes-legs-4'])
    expect(filterTemplates('Точечные тренировки', 'Сила')).toEqual([])
  })

  it('программа из шаблона получает свежие идентификаторы и стабильные exerciseId', () => {
    const template = TEMPLATES.find(t => t.id === 'base')!
    const a = planFromTemplate(template), b = planFromTemplate(template)
    expect(a.name).toBe(template.name)
    expect(a.days.map(d => [d.name, d.focus, d.weekday])).toEqual([['Верх A', 'Грудь и трицепс', 2], ['Верх B', 'Спина, плечи и бицепс', 4], ['Ноги', 'Ноги и пресс', 6]])
    const ids = a.days.flatMap(d => [d.id, ...d.items.map(i => i.id)])
    expect(new Set(ids).size).toBe(ids.length)
    expect(a.days[0].id).not.toBe(b.days[0].id)
    expect(a.days[0].items[0]).toMatchObject({exerciseId: 'Barbell_Bench_Press_-_Medium_Grip', sets: 4, reps: '6–8'})
    expect(a.days[0].items[0].exerciseId).toBe(b.days[0].items[0].exerciseId)
    expect(a.days.flatMap(d => d.items).every(i => !i.exerciseId.startsWith('custom:'))).toBe(true)
    expect('versionOf' in a || 'builtin' in a).toBe(false)
  })

  it('источники методики — рабочие ссылки', () => {
    expect(TEMPLATE_SOURCES).toHaveLength(4)
    for (const source of TEMPLATE_SOURCES) expect(source.url).toMatch(/^https:\/\//)
  })
})
