// «Что проверить»: подсказки по дневнику. Простые правила из domain/insights.ts — не тренер и не врач.
import {useMemo} from 'react'
import {setPref, useApp, useList, usePlans, usePref} from '../data/hooks'
import {clampGoal, energyTonnage, exerciseInsights, missedPlanned, tonnageChange, weekGoal, type Insight, type InsightKind} from '../domain/insights'
import {currentGym} from '../domain/planning'
import {today} from '../domain/types'
import {Icon} from '../ui/icons'
import {count, Empty, fmt, fmtDate, fmtVolume, HBar, plural, Ring, Row, Stat} from '../ui/kit'
import {back, go} from '../ui/router'
import {More, openExercise, useAnalytics} from './statsParts'

const GROUPS: {kind: InsightKind; title: string; note: string}[] = [
  {kind: 'increase', title: 'Можно прибавить', note: 'В прошлый раз все рабочие подходы дошли до верхней границы повторов.'},
  {kind: 'down', title: 'Результат снижается', note: 'Расчётный максимум двух последних тренировок ниже двух предыдущих больше чем на 5%.'},
  {kind: 'plateau', title: 'Плато', note: 'Лучший подход не менялся четыре тренировки подряд.'},
  {kind: 'skipped', title: 'Часто пропускается', note: 'Упражнение есть в дне программы, но в последних тренировках этого дня его нет.'},
  {kind: 'stale', title: 'Давно не выполнялось', note: 'Больше трёх недель без записей.'},
]

function describe(i: Insight): {sub: string; value?: string} {
  switch (i.kind) {
    case 'increase': return {sub: 'Попробуй прибавить в следующий раз', value: `${fmt(i.weight)} кг`}
    case 'down': return {sub: 'Расчётный максимум за 4 тренировки', value: i.change != null ? `−${fmt(Math.abs(i.change))}%` : undefined}
    case 'plateau': return {sub: '4 тренировки подряд один и тот же лучший подход', value: `${fmt(i.weight)} × ${i.reps}`}
    case 'skipped': return {sub: `Нет в ${i.missed} из ${i.of} последних тренировок этого дня программы`}
    case 'stale': return {sub: i.last ? `Последний раз — ${fmtDate(i.last)}` : 'Есть в программе, записей пока нет'}
  }
}

export default function Insights() {
  const {store} = useApp()
  const {workouts, finished} = useAnalytics()
  const plans = usePlans()
  const training = usePref('training')
  const gyms = usePref('gyms')
  const calendar = usePref('calendar')
  const dayLogs = useList('day')
  const date = today()

  const plan = useMemo(() => plans.find(p => p.id === training.activePlan) || plans[0], [plans, training.activePlan])
  const week = useMemo(() => weekGoal(finished, date, training.goal), [finished, date, training.goal])
  const tonnage = useMemo(() => tonnageChange(finished, date), [finished, date])
  const hints = useMemo(() => exerciseInsights(finished, {date, plan, training, gym: currentGym(gyms)}), [finished, date, plan, training, gyms])
  const missed = useMemo(() => missedPlanned(workouts, calendar.planned, date), [workouts, calendar.planned, date])
  const energy = useMemo(() => {
    const map = new Map<string, number>()
    for (const {id, data} of dayLogs) if (data.check?.[1]) map.set(id, data.check[1])
    return energyTonnage(finished, map)
  }, [dayLogs, finished])

  const setGoal = (goal: number) => void setPref(store, 'training', {goal: clampGoal(goal)})
  const planLabel = (planId: string, dayId: string) => {
    const p = plans.find(x => x.id === planId)
    return [p?.name || 'Удалённая программа', p?.days.find(d => d.id === dayId)?.name].filter(Boolean).join(' · ')
  }
  const [now, nowUnit] = fmtVolume(tonnage.now), [before, beforeUnit] = fmtVolume(tonnage.before)
  const energyMax = energy ? Math.max(...energy.rows.map(r => r.average)) : 0
  const enough = finished.length >= 3

  return <div className="page">
    <button className="back" onClick={() => back('/')}><Icon name="back" size={20}/>Сегодня</button>
    <header className="page-head"><h1 className="h1">Что проверить</h1></header>
    <p className="muted" style={{marginTop: 'calc(-1 * var(--s3))', marginBottom: 'var(--s5)', maxWidth: 640}}>
      Подсказки по простым правилам из твоего дневника. Это ориентиры, а не тренерские или медицинские рекомендации — решение за тобой.</p>

    <div className="cols">
      <div>
        <section className="panel" aria-label="Цель недели">
          <div className="stats-goal">
            <Ring value={week.done / week.goal} size={76} color={week.done >= week.goal ? 'var(--good)' : undefined}>
              <span className="num" style={{fontSize: 24, fontWeight: 700}}>{week.done}<span className="dim" style={{fontSize: 16}}>/{week.goal}</span></span></Ring>
            <div className="grow">
              <h2 className="h2">Цель недели</h2>
              <p className="muted small">{week.done >= week.goal ? 'Цель выполнена. Отдых — тоже часть плана.'
                : `Осталось ${count(week.left, 'тренировка', 'тренировки', 'тренировок')}, до конца недели ${week.daysLeft ? count(week.daysLeft + 1, 'день', 'дня', 'дней') + ' с сегодняшним' : 'только сегодня'}.`}</p>
            </div>
          </div>
          <div className="row-b mt4">
            <span className="label">Тренировок в неделю</span>
            <div className="stats-stepper">
              <button className="icon-btn solid" aria-label="Уменьшить цель" disabled={week.goal <= 1} onClick={() => setGoal(week.goal - 1)}><Icon name="minus"/></button>
              <b aria-live="polite">{week.goal}</b>
              <button className="icon-btn solid" aria-label="Увеличить цель" disabled={week.goal >= 14} onClick={() => setGoal(week.goal + 1)}><Icon name="plus"/></button>
            </div>
          </div>
        </section>

        <section className="section" aria-label="Тоннаж за 7 дней">
          <div className="section-head"><h2 className="h2">Тоннаж за 7 дней</h2><button onClick={() => go('/progress')}>Прогресс</button></div>
          <div className="stats two">
            <Stat value={now} unit={nowUnit} label={`Последние 7 дней · ${count(tonnage.count, 'тренировка', 'тренировки', 'тренировок')}`}
              delta={tonnage.change != null
                ? <div className={'delta ' + (tonnage.change > 0 ? 'good' : tonnage.change < 0 ? 'bad' : 'dim')}>{tonnage.change > 0 ? '+' : tonnage.change < 0 ? '−' : ''}{fmt(Math.abs(tonnage.change))}%</div>
                : <div className="delta dim">нет данных для сравнения</div>}/>
            <Stat value={before} unit={beforeUnit} label={`Предыдущие 7 дней · ${count(tonnage.countBefore, 'тренировка', 'тренировки', 'тренировок')}`}/>
          </div>
          {tonnage.change != null && Math.abs(tonnage.change) >= 30 && <p className="caption mt2">
            Разница больше 30%. Резкие скачки объёма стоит делать осознанно — проверь, так ли задумано.</p>}
        </section>

        {missed.length > 0 && <section className="section">
          <div className="section-head"><h2 className="h2">Пропуски в календаре</h2><span className="caption">за 30 дней · {missed.length}</span></div>
          <More items={missed} page={4}>{m => <li key={m.date + m.plan + m.day}>
            <Row icon="calendar" title={fmtDate(m.date)} sub={planLabel(m.plan, m.day)} onClick={() => go('/history?view=calendar&date=' + m.date)}/></li>}</More>
          <p className="caption mt2">Запланировано, но завершённой тренировки в этот день нет. Запись можно перенести или снять в календаре.</p>
        </section>}

        {energy && <section className="section">
          <div className="section-head"><h2 className="h2">Энергия и тоннаж</h2></div>
          <div className="panel tight">
            {energy.rows.map(r => <HBar key={r.level} label={`Энергия ${r.level} · ${r.count} ${plural(r.count, 'раз', 'раза', 'раз')}`} value={r.average} max={energyMax}
              right={fmtVolume(r.average).join(' ')}/>)}
            <p className="caption mt2">Средний тоннаж тренировки при разной самооценке энергии, по {count(energy.days, 'оценённому дню', 'оценённым дням', 'оценённым дням')}.
              Совпадение не означает причину — это наблюдение, а не вывод.</p>
          </div>
        </section>}
      </div>

      <div>
        {hints.length ? GROUPS.map(group => {
          const items = hints.filter(h => h.kind === group.kind)
          if (!items.length) return null
          return <section className="section" key={group.kind}>
            <div className="section-head"><h2 className="h2">{group.title}</h2><span className="caption">{items.length}</span></div>
            <More items={items} page={5}>{i => {
              const {sub, value} = describe(i)
              return <li key={i.exerciseId}><Row title={i.name} sub={sub} onClick={() => go(openExercise(i.exerciseId))}
                right={value && <span className={'stats-value' + (i.kind === 'down' ? ' bad' : i.kind === 'increase' ? ' good' : '')}>{value}</span>}/></li>
            }}</More>
            <p className="caption mt2">{group.note}</p>
          </section>
        }) : <section className="section">
          {enough
            ? <Empty icon="check" title="Проверять нечего" text="По упражнениям программы и тем, что ты делаешь регулярно, правила ничего не нашли: нет спадов, плато и долгих пропусков."/>
            : <Empty icon="target" title="Пока мало данных" text="Подсказки по упражнениям появятся после трёх-четырёх завершённых тренировок: приложению нужно с чем сравнивать.">
              <button className="btn primary" onClick={() => go('/?start=1')}>Начать тренировку</button></Empty>}
        </section>}
        {!energy && enough && <p className="caption mt4">Блок «Энергия и тоннаж» появится, когда самочувствие будет отмечено хотя бы в пять тренировочных дней (экран «Сегодня» → «Самочувствие»).</p>}
      </div>
    </div>
  </div>
}
