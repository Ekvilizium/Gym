import {useId, useMemo, useState} from 'react'
import {setPref, useApp, useList, usePref, useRecord} from '../data/hooks'
import {shiftDate, today, uid, type DayLog, type Food, type Prefs} from '../domain/types'
import {Icon} from '../ui/icons'
import {Empty, fmt, fmt0, fmtDate, HBar, NumberField, Ring, Sheet, Stat, toast} from '../ui/kit'
import {back} from '../ui/router'
import './Nutrition.css'

const MEALS = ['Завтрак', 'Обед', 'Ужин', 'Перекус']
const GLASS = 250
const DEFAULT_WATER = 2000
const MACROS = [['k', 'Калории', 'ккал'], ['p', 'Белки', 'г'], ['f', 'Жиры', 'г'], ['c', 'Углеводы', 'г']] as const
type Macro = (typeof MACROS)[number][0]
const macros = (food: Partial<Food>) => [food.k != null && `${fmt0(food.k)} ккал`, food.p != null && `Б ${fmt(food.p)}`, food.f != null && `Ж ${fmt(food.f)}`, food.c != null && `У ${fmt(food.c)}`].filter(Boolean).join(' · ')
const positive = (value: number | undefined) => (value != null && value >= 0 ? value : undefined)

function FoodEditor({edit, known, onSave, onClose}: {edit?: Food; known: Food[]; onSave: (food: Food) => void; onClose: () => void}) {
  const [food, setFood] = useState<Partial<Food>>(edit || {meal: guessMeal()})
  const names = useId()
  const name = (food.name || '').trim()
  const setName = (value: string) => {
    // Знакомый продукт — подставляем его прошлые значения, если свои ещё не введены.
    const match = known.find(item => item.name.toLowerCase() === value.trim().toLowerCase())
    const blank = MACROS.every(([key]) => food[key] == null)
    setFood(current => (match && blank ? {...current, name: value, k: match.k, p: match.p, f: match.f, c: match.c} : {...current, name: value}))
  }
  const save = () => {
    const clean: Food = {id: edit?.id || uid(), name: name.slice(0, 200)}
    if (food.meal) clean.meal = food.meal
    for (const [key] of MACROS) if (food[key] != null) clean[key] = food[key]
    onSave(clean); onClose()
  }
  return <Sheet title={edit ? 'Изменить запись' : 'Добавить еду'} onClose={onClose}
    footer={<button className="btn primary lg wide" disabled={!name} onClick={save}>{edit ? 'Сохранить изменения' : 'Добавить в день'}</button>}>
    <div className="col gap4">
      <label className="field"><span>Что съел</span>
        <input className="input" list={names} value={food.name || ''} maxLength={200} placeholder="Например: творог 5%, 200 г" autoComplete="off" onChange={event => setName(event.target.value)}/>
        <datalist id={names}>{known.map(item => <option key={item.name} value={item.name}/>)}</datalist></label>
      <label className="field"><span>Приём пищи</span>
        <select className="select" value={food.meal || ''} onChange={event => setFood({...food, meal: event.target.value || undefined})}>
          <option value="">Не указан</option>{MEALS.map(meal => <option key={meal}>{meal}</option>)}
          {food.meal && !MEALS.includes(food.meal) && <option>{food.meal}</option>}</select></label>
      <div className="nutrition-grid">
        {MACROS.map(([key, label, unit]) => <NumberField key={key} label={label} unit={unit} value={food[key]}
          onChange={value => setFood(current => ({...current, [key]: positive(value)}))}/>)}
      </div>
      <p className="caption">Значения — на всю порцию. Достаточно названия: числа можно добавить позже.</p>
    </div>
  </Sheet>
}
function guessMeal() {
  const hour = new Date().getHours()
  return hour < 11 ? MEALS[0] : hour < 16 ? MEALS[1] : hour < 22 ? MEALS[2] : MEALS[3]
}

function Goals({onClose}: {onClose: () => void}) {
  const {store} = useApp()
  const saved = usePref('nutrition')
  const [goals, setGoals] = useState<Prefs['nutrition']>(saved)
  const field = (key: keyof Prefs['nutrition'], label: string, unit: string) =>
    <NumberField key={key} label={label} unit={unit} decimal={false} value={goals[key]} placeholder="нет цели"
      onChange={value => setGoals(current => ({...current, [key]: value && value > 0 ? value : undefined}))}/>
  return <Sheet title="Цели на день" onClose={onClose}
    footer={<button className="btn primary lg wide" onClick={() => { void setPref(store, 'nutrition', {k: goals.k, p: goals.p, f: goals.f, c: goals.c, water: goals.water}); toast('Цели сохранены'); onClose() }}>Сохранить цели</button>}>
    <p className="muted small">Задай только то, за чем следишь. Пустое поле — без цели. Это твои ориентиры, а не рекомендации приложения.</p>
    <div className="nutrition-grid mt4">
      {MACROS.map(([key, label, unit]) => field(key, label, unit))}
      {field('water', 'Вода', 'мл')}
    </div>
  </Sheet>
}

export default function Nutrition() {
  const {store} = useApp()
  const now = today()
  const [date, setDate] = useState(now)
  const day = useRecord('day', date)
  const days = useList('day')
  const goals = usePref('nutrition')
  const [editor, setEditor] = useState<{edit?: Food} | null>(null)
  const [goalsOpen, setGoalsOpen] = useState(false)
  const food = day?.food || []
  const water = day?.water || 0
  const waterGoal = goals.water || DEFAULT_WATER

  // Продукты из истории: последние значения каждого названия, свежие сверху.
  const known = useMemo(() => {
    const seen = new Map<string, Food>()
    for (const entry of [...days].sort((a, b) => b.id.localeCompare(a.id)))
      for (const item of [...(entry.data.food || [])].reverse()) {
        const key = item.name.trim().toLowerCase()
        if (key && !seen.has(key)) seen.set(key, item)
      }
    return [...seen.values()]
  }, [days])
  const repeatable = useMemo(() => known.filter(item => !food.some(own => own.name.trim().toLowerCase() === item.name.trim().toLowerCase())).slice(0, 8), [known, food])
  const total = useMemo(() => Object.fromEntries(MACROS.map(([key]) => [key, food.reduce((sum, item) => sum + (item[key] || 0), 0)])) as Record<Macro, number>, [food])

  const write = (patch: Partial<DayLog>) => store.put('day', date, {...(store.get('day', date) || {date}), ...patch})
  const saveFood = (item: Food) => {
    const current = store.get('day', date)?.food || []
    void write({food: current.some(x => x.id === item.id) ? current.map(x => (x.id === item.id ? item : x)) : [...current, item]})
  }
  const removeFood = (item: Food) => {
    const current = store.get('day', date)?.food || []
    const index = current.findIndex(x => x.id === item.id)
    void write({food: current.filter(x => x.id !== item.id)})
    toast(`«${item.name}» удалено`, 'Вернуть', () => {
      const list = [...(store.get('day', date)?.food || [])]
      if (!list.some(x => x.id === item.id)) { list.splice(Math.max(0, index), 0, item); void write({food: list}) }
    })
  }
  const repeat = (item: Food) => { saveFood({...item, id: uid(), meal: item.meal}); toast(`«${item.name}» добавлено`) }
  const setWater = (value: number) => void write({water: Math.max(0, Math.min(20000, value))})
  const title = date === now ? 'Сегодня' : date === shiftDate(now, -1) ? 'Вчера' : fmtDate(date)
  const withGoals = MACROS.filter(([key]) => goals[key])

  return <div className="page">
    <button className="back" onClick={() => back('/profile')}><Icon name="back" size={20}/>Профиль</button>
    <header className="page-head"><h1 className="h1">Питание</h1>
      <div className="page-tools"><button className="btn sm" onClick={() => setGoalsOpen(true)}><Icon name="target" size={18}/>Цели</button></div></header>

    <div className="nutrition-day" role="group" aria-label="День">
      <button className="icon-btn solid" aria-label="Предыдущий день" onClick={() => setDate(shiftDate(date, -1))}><Icon name="back"/></button>
      <div className="center grow"><b className="lead">{title}</b>{date !== now && <button className="btn ghost sm" style={{display: 'flex', margin: '0 auto'}} onClick={() => setDate(now)}>Вернуться к сегодня</button>}</div>
      <button className="icon-btn solid" aria-label="Следующий день" disabled={date >= now} style={date >= now ? {opacity: .35} : undefined} onClick={() => setDate(shiftDate(date, 1))}><Icon name="next"/></button>
    </div>

    <div className="cols mt6">
      <div>
        <section aria-label="Итог дня">
          <div className="stats four">
            {MACROS.map(([key, label, unit]) => <Stat key={key} value={key === 'k' ? fmt0(total[key]) : fmt(Math.round(total[key] * 10) / 10)} unit={unit}
              label={goals[key] ? `${label} · цель ${fmt0(goals[key]!)}` : label}/>)}
          </div>
          {withGoals.length > 0 ? <div className="mt4">
            {withGoals.map(([key, label]) => <HBar key={key} label={label} value={Math.min(total[key], goals[key]!)} max={goals[key]!}
              right={<span className="nutrition-pct">{fmt0((total[key] / goals[key]!) * 100)}%</span>}/>)}
          </div> : <p className="caption mt4">Целей пока нет. <button className="nutrition-link" onClick={() => setGoalsOpen(true)}>Задать цели на день</button></p>}
        </section>

        <section className="section" aria-label="Еда за день">
          <div className="section-head"><h2 className="h2">Еда</h2></div>
          {food.length ? <ul className="list">
            {food.map(item => <li key={item.id} className="item">
              <button className="grow nutrition-row" onClick={() => setEditor({edit: item})}>
                <span className="item-title wrap" style={{display: 'block'}}><span className="sr-only">Изменить: </span>{item.name}</span>
                <span className="item-sub" style={{display: 'block'}}>{[item.meal, macros(item)].filter(Boolean).join(' · ') || 'Без чисел — нажми, чтобы добавить'}</span></button>
              <button className="icon-btn" aria-label={`Удалить: ${item.name}`} onClick={() => removeFood(item)}><Icon name="trash" size={20}/></button>
            </li>)}
          </ul> : <Empty icon="food" title={date === now ? 'Сегодня ещё ничего не записано' : 'За этот день записей нет'} text="Добавь первый приём пищи — итог дня посчитается сам."/>}
          <button className="btn primary wide mt4" onClick={() => setEditor({})}><Icon name="plus" size={20}/>Добавить еду</button>
        </section>
      </div>

      <div>
        <section className="section" aria-label="Вода">
          <div className="section-head"><h2 className="h2">Вода</h2></div>
          <div className="panel tight row gap4">
            <Ring value={water / waterGoal} size={84} color="var(--plate-20)"><Icon name="water" size={26}/></Ring>
            <div className="grow">
              <div className="stat-value">{fmt0(water)}<small>мл</small></div>
              <div className="caption">{goals.water ? `цель ${fmt0(goals.water)} мл` : `ориентир ${fmt0(DEFAULT_WATER)} мл — свою цель можно задать в целях`}</div>
              <div className="btn-row mt2">
                <button className="btn sm" disabled={!water} onClick={() => setWater(water - GLASS)} aria-label={`−${GLASS} мл, убрать воду`}>−{GLASS}</button>
                <button className="btn sm primary" onClick={() => setWater(water + GLASS)} aria-label={`+${GLASS} мл, добавить воду`}>+{GLASS} мл</button>
                <button className="btn sm quiet" disabled={!water} onClick={() => { const before = water; setWater(0); toast('Вода сброшена', 'Вернуть', () => setWater(before)) }}>Сбросить</button>
              </div>
            </div>
          </div>
        </section>

        {repeatable.length > 0 && <section className="section" aria-label="Повторить из истории">
          <div className="section-head"><h2 className="h2">Повторить</h2></div>
          <ul className="list">
            {repeatable.map(item => <li key={item.name} className="item">
              <span className="grow"><span className="item-title wrap" style={{display: 'block'}}>{item.name}</span>
                {macros(item) && <span className="item-sub" style={{display: 'block'}}>{macros(item)}</span>}</span>
              <button className="btn sm" onClick={() => repeat(item)} aria-label={`Повторить: ${item.name}`}><Icon name="plus" size={18}/>Повторить</button>
            </li>)}
          </ul>
        </section>}
      </div>
    </div>

    {editor && <FoodEditor edit={editor.edit} known={known} onSave={saveFood} onClose={() => setEditor(null)}/>}
    {goalsOpen && <Goals onClose={() => setGoalsOpen(false)}/>}
  </div>
}
