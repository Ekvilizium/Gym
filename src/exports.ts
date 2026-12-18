import { work, type Session } from './training';
import { volume } from './engine';

function download(blob: Blob, name: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}
export function reminder(date: string, time: string, title: string) {
  if (!time) return;
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const clean = title
    .replaceAll('\\', '\\\\')
    .replace(/[\r\n]+/g, ' ')
    .replace(/[,;]/g, (x) => '\\' + x);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Gym//Training//RU',
    'BEGIN:VEVENT',
    'UID:' + crypto.randomUUID() + '@gym',
    'DTSTAMP:' + stamp,
    'DTSTART:' + date.replaceAll('-', '') + 'T' + time.replace(':', '') + '00',
    'DURATION:PT1H',
    'SUMMARY:Gym · ' + clean,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'DESCRIPTION:Gym',
    'TRIGGER:-PT30M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ];
  download(new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' }), 'gym-' + date + '.ics');
}
export function shareCard(s: Session) {
  const canvas = document.createElement('canvas');
  const list = s.ex.filter((e) => e.rows.some(work)).slice(0, 12);
  canvas.width = 1080;
  canvas.height = Math.max(1080, 540 + list.length * 76);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#101012';
  ctx.fillRect(0, 0, 1080, canvas.height);
  const line = (text: string, x: number, y: number, size: number, color = '#ffffff', width = 920) => {
    ctx.fillStyle = color;
    ctx.font = 'bold ' + size + 'px Manrope, sans-serif';
    ctx.fillText(text, x, y, width);
  };
  line('GYM    /    ' + s.date, 72, 110, 42, '#ff6a40');
  line(s.name, 72, 238, 74);
  line(Math.round(volume(s)).toLocaleString('ru-RU') + ' кг', 72, 364, 82, '#ff6a40');
  line(s.ex.flatMap((e) => e.rows).filter((r) => r.done).length + ' подходов', 660, 356, 40, '#ccccd1', 320);
  list.forEach((e, i) => {
    const r = e.rows.filter(work).sort((a, b) => +b.w - +a.w || +b.r - +a.r)[0];
    line(e.name, 72, 500 + i * 76, 32, '#dddde0', 615);
    line(
      r.seconds ? r.seconds + ' с' : (+r.w ? r.w + ' кг × ' : '') + r.r + ' повт.',
      730,
      500 + i * 76,
      30,
      'white',
      280,
    );
  });
  canvas.toBlob((blob) => {
    if (blob) download(blob, 'gym-' + s.date + '.png');
  });
}
