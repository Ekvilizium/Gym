import { suggestedLoad, sessionVolume, workSets } from './analytics';
import type { Session } from './model';

export function trainingAdvice(current: Session[], previous: Session[], missing: number) {
  const history = current.filter(session => session.status === 'complete');
  if (!history.length) return ['Пока мало записей. Сделай несколько тренировок, чтобы появились рекомендации на основе подходов.'];
  const messages: string[] = [];
  if (missing > 0) messages.push(`За эту неделю пропущено дней по программе: ${missing}. Если есть возможность, перенеси один из дней.`);
  const sets = history.flatMap(session => session.entries.flatMap(entry => workSets(entry)));
  const closeToFailure = sets.filter(set => set.rir === 0 || (set.rpe ?? 0) >= 10).length;
  if (closeToFailure >= 4) messages.push(`За период отмечено подходов без запаса: ${closeToFailure}. Перед увеличением нагрузки проверь самочувствие.`);
  const volume = history.reduce((sum, session) => sum + sessionVolume(session), 0);
  const comparison = previous.reduce((sum, session) => sum + sessionVolume(session), 0);
  if (comparison > 0 && volume > comparison * 1.25) messages.push(`Тоннаж выше прошлого периода на ${Math.round((volume / comparison - 1) * 100)}%. Проверь, переносишь ли ты такой объём.`);
  const available = history[0].entries.map(entry => ({ name: entry.name, advice: suggestedLoad(entry) })).find(item => item.advice);
  if (available?.advice) {
    const { name, advice } = available;
    messages.push(advice.increase ? `${name}: можно попробовать ${advice.weight} кг. Прежний вес дал верхнюю границу повторений во всех рабочих подходах.` : `${name}: сохрани ${advice.weight} кг и попробуй довести повторения до верхней границы программы.`);
  }
  return messages.length ? messages : ['Повтори последние записанные рабочие подходы и оцени, сколько повторений оставалось в запасе.'];
}
