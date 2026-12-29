// Программы: свои программы, выбор активной, готовые шаблоны и вход в библиотеку упражнений.
import {useMemo, useRef, useState} from 'react'
import {deletePlan} from '../data/actions'
import {setPref, useApp, useList, usePlans, usePref, useWorkouts} from '../data/hooks'
import {database} from '../domain/exerciseDatabase'
import {estimateMinutes, WEEKDAYS_SHORT, weekdayOf} from '../domain/planning'
import type {Plan} from '../domain/types'
import {Icon} from '../ui/icons'
import {Confirm, count, Empty, fmt, Row, Sheet, toast} from '../ui/kit'
import {go} from '../ui/router'
import Templates from './Templates'

type Listed = Plan & {id: string}

function summary(plan: Plan) {
  const items = plan.days.reduce((n, day) => n + day.items.length, 0)
  const week = plan.days.map(weekdayOf).filter(w => w >= 0).map(w => WEEKDAYS_SHORT[w]).join(', ')
  return [count(plan.days.length, 'день', 'дня', 'дней'), count(items, 'упражнение', 'упражнения', 'упражнений'), week].filter(Boolean).join(' · ')
}

export default function Plans(_props: {id?: string}) {
  const {store} = useApp()
  const plans = usePlans()
  const training = usePref('training')
  const workouts = useWorkouts()
  const custom = useList('exercise')
  const [menu, setMenu] = useState<Listed | null>(null)
  const [remove, setRemove] = useState<Listed | null>(null)
  const templates = useRef<HTMLElement>(null)

  // Активная — выбранная в настройках, иначе первая (так же её определяет экран «Сегодня»).
  const activeId = plans.find(p => p.id === training.activePlan)?.id ?? plans[0]?.id
  const sorted = useMemo(() => [...plans].sort((a, b) =>
    Number(b.id === activeId) - Number(a.id === activeId) || a.name.localeCompare(b.name, 'ru')), [plans, activeId])
  const used = (id: string) => workouts.filter(w => w.planId === id && w.finished && !w.trashedAt).length
  const activate = (plan: Listed) => { void setPref(store, 'training', {activePlan: plan.id}); toast(`Активная программа — «${plan.name}»`) }

  return <div className="page">
    <header className="page-head">
      <h1 className="h1">Программы</h1>
      {plans.length > 0 && <div className="page-tools">
        <button className="btn primary" onClick={() => go('/plans/new')}><Icon name="plus" size={20}/>Создать программу</button></div>}
    </header>

    <div className="cols">
      <div>
        <section aria-label="Мои программы">
          {sorted.length ? <ul className="list">
            {sorted.map(plan => {
              const active = plan.id === activeId
              return <li key={plan.id} className="row" style={{gap: 0}}>
                <button className="item grow" onClick={() => go('/plans/' + plan.id)} aria-label={`${plan.name}${active ? ', активная' : ''}. Открыть редактор`}>
                  <span className="grow">
                    <span className="item-title wrap" style={{display: 'block'}}>{plan.name}{active && <span className="tag good" style={{marginLeft: 8, verticalAlign: 2}}>активная</span>}</span>
                    <span className="item-sub" style={{display: 'block'}}>{summary(plan)}</span>
                  </span>
                </button>
                {!active && <button className="btn sm" style={{flex: 'none'}} onClick={() => activate(plan)} aria-label={`Сделать «${plan.name}» активной`}>Выбрать</button>}
                <button className="icon-btn" style={{margin: '0 4px'}} onClick={() => setMenu(plan)} aria-label={`Действия с программой «${plan.name}»`}><Icon name="more"/></button>
              </li>
            })}
          </ul> : <div className="panel">
            <Empty icon="plans" title="Программ пока нет" text="Программа подсказывает, что тренировать сегодня, и помнит подходы и веса. Возьми готовую — её можно менять как угодно — или собери свою.">
              <div className="btn-row">
                <button className="btn primary" onClick={() => templates.current?.scrollIntoView({behavior: 'smooth', block: 'start'})}>Выбрать готовую</button>
                <button className="btn" onClick={() => go('/plans/new')}>Собрать свою</button>
              </div>
            </Empty>
          </div>}
          {sorted.length > 0 && <p className="caption mt2">Активная программа предлагается на экране «Сегодня». Начать можно тренировку из любой.</p>}
        </section>

        <section className="section" aria-label="Упражнения">
          <div className="list">
            <Row icon="barbell" title="Библиотека упражнений" onClick={() => go('/library')}
              sub={`${fmt(database.length)} в каталоге${custom.length ? ` · ${count(custom.length, 'своё', 'своих', 'своих')}` : ''} · поиск, избранное, свои упражнения`}/>
          </div>
        </section>
      </div>

      <div>
        <section className="section" aria-label="Готовые программы" ref={templates} style={{scrollMarginTop: 16}}>
          <div className="section-head"><h2 className="h2">Готовые программы</h2></div>
          <Templates/>
        </section>
      </div>
    </div>

    {menu && <Sheet title={menu.name} onClose={() => setMenu(null)}>
      <p className="muted small">{summary(menu)}{menu.days.length ? ` · до ~${Math.max(...menu.days.map(day => estimateMinutes(day.items, training.rest ?? 90)))} мин на тренировку` : ''}</p>
      <div className="list mt4">
        {menu.id !== activeId && <Row icon="check" title="Сделать активной" sub="Будет предлагаться на экране «Сегодня»" chevron={false} onClick={() => { activate(menu); setMenu(null) }}/>}
        <Row icon="edit" title="Изменить" sub="Дни, упражнения, нагрузка" onClick={() => { setMenu(null); go('/plans/' + menu.id) }}/>
        <Row icon="copy" title="Дублировать" sub="Откроется копия — её можно править, не трогая исходную" onClick={() => { setMenu(null); go('/plans/new?copy=' + encodeURIComponent(menu.id)) }}/>
        <Row icon="trash" title="Удалить программу" sub="История тренировок сохранится" chevron={false} onClick={() => { setRemove(menu); setMenu(null) }}/>
      </div>
    </Sheet>}
    {remove && <Confirm title="Удалить программу?" danger action="Удалить программу" onClose={() => setRemove(null)}
      text={<>«{remove.name}» и её прежние версии будут удалены.{used(remove.id) ? ` Тренировки по ней (${used(remove.id)}) останутся в истории и в статистике.` : ' История тренировок не изменится.'}</>}
      onConfirm={() => { void deletePlan(store, remove.id); toast('Программа удалена') }}/>}
  </div>
}
