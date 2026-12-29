// Напоминание о тренировке в формате iCalendar (.ics): событие на час с напоминанием за 30 минут.

/** Экранирование текста по RFC 5545. */
export const icsText = (text: string) =>
  text.replaceAll('\\', '\\\\').replace(/[\r\n]+/g, ' ').replace(/[,;]/g, x => '\\' + x).trim()

export const validTime = (time: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(time)

/**
 * Текст файла .ics. Время — «плавающее» (без часового пояса): событие встанет на указанное время
 * в календаре устройства. Возвращает null, если дата или время некорректны.
 */
export function reminderIcs(date: string, time: string, title: string, options: {uid?: string; now?: Date; alarm?: number} = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !validTime(time)) return null
  const stamp = (options.now || new Date()).toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z'
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Gym Next//Training//RU',
    'BEGIN:VEVENT',
    'UID:' + (options.uid || crypto.randomUUID()) + '@gym',
    'DTSTAMP:' + stamp,
    'DTSTART:' + date.replaceAll('-', '') + 'T' + time.replace(':', '') + '00',
    'DURATION:PT1H',
    'SUMMARY:' + icsText('Тренировка · ' + title),
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'DESCRIPTION:' + icsText(title),
    `TRIGGER:-PT${options.alarm ?? 30}M`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n')
}
export const reminderFile = (date: string) => `gym-${date}.ics`
