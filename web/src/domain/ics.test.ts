import {describe, expect, it} from 'vitest'
import {icsText, reminderFile, reminderIcs, validTime} from './ics'

describe('напоминание .ics', () => {
  it('собирает событие с временем и напоминанием за 30 минут', () => {
    const text = reminderIcs('2026-03-14', '18:30', 'Верх; жим, тяга\nвечер', {uid: 'u1', now: new Date('2026-03-01T10:00:00Z')})!
    const lines = text.split('\r\n')
    expect(lines[0]).toBe('BEGIN:VCALENDAR')
    expect(lines).toContain('UID:u1@gym')
    expect(lines).toContain('DTSTAMP:20260301T100000Z')
    expect(lines).toContain('DTSTART:20260314T183000')
    expect(lines).toContain('TRIGGER:-PT30M')
    expect(lines).toContain('SUMMARY:Тренировка · Верх\\; жим\\, тяга вечер')
    expect(lines.at(-2)).toBe('END:VCALENDAR')
    expect(text.endsWith('\r\n')).toBe(true)
  })
  it('не создаёт файл с некорректной датой или временем', () => {
    expect(reminderIcs('2026-03-14', '', 'x')).toBeNull()
    expect(reminderIcs('2026-03-14', '25:00', 'x')).toBeNull()
    expect(reminderIcs('14.03.2026', '10:00', 'x')).toBeNull()
    expect(validTime('07:05')).toBe(true)
  })
  it('экранирует обратную косую черту и даёт имя файла', () => {
    expect(icsText('a\\b')).toBe('a\\\\b')
    expect(reminderFile('2026-03-14')).toBe('gym-2026-03-14.ics')
  })
})
