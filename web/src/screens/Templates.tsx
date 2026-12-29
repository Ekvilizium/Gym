// Каталог готовых программ: фильтры, предпросмотр по дням, добавление в свои программы.
import {useMemo, useState} from 'react'
import {savePlan} from '../data/actions'
import {setPref, useApp, usePref} from '../data/hooks'
import {lookup} from '../domain/exerciseDatabase'
import {estimateMinutes, WEEKDAYS} from '../domain/planning'
import {filterTemplates, planFromTemplate, TEMPLATE_CATEGORIES, TEMPLATE_GOALS, TEMPLATE_SOURCES, TEMPLATES, type Template} from '../domain/templates'
import {uid} from '../domain/types'
import {Icon} from '../ui/icons'
import {count, Disclosure, Empty, Sheet, toast} from '../ui/kit'
import {go} from '../ui/router'
import {Thumb} from '../workout/Picker'

const SHORT_LIST = 8
const rhythm = (template: Template) => template.short ? 'короткий комплекс' : `${count(template.days.length, 'день', 'дня', 'дней')} в неделю`

function Preview({template, onClose}: {template: Template; onClose: () => void}) {
  const {store} = useApp()
  const training = usePref('training')
  const plan = useMemo(() => planFromTemplate(template), [template])
  const add = () => {
    const id = uid()
    void savePlan(store, id, planFromTemplate(template))
    void setPref(store, 'training', {activePlan: id})
    onClose()
    toast(`«${template.name}» добавлена и выбрана`, 'Открыть', () => go('/plans/' + id))
  }
  return <Sheet title={template.name} onClose={onClose} footer={
    <button className="btn primary lg wide" onClick={add}><Icon name="plus" size={22}/>Добавить и выбрать</button>}>
    <div className="chips wrap">
      <span className="tag action">{template.goal}</span><span className="tag">{template.level}</span>
      <span className="tag">{rhythm(template)}</span><span className="tag">{template.equipment}</span>
    </div>
    <p className="muted small mt4">
      {template.short && 'Короткий комплекс можно выполнить отдельно или добавить к основной тренировке. '}
      {template.goal === 'Снижение веса' && 'Силовые помогают сохранять мышцы; снижение веса зависит от энергетического баланса. '}
      Начни с веса, с которым остаётся запас 2–3 повторения. Отдыхай 90–180 секунд, после тяжёлых подходов — дольше.
    </p>
    <div className="plain-list mt2">
      {plan.days.map((day, index) => <Disclosure key={day.id} open={index === 0} title={day.name}
        sub={[day.weekday != null ? WEEKDAYS[day.weekday] : '', count(day.items.length, 'упражнение', 'упражнения', 'упражнений'), `~${estimateMinutes(day.items, training.rest ?? 90)} мин`].filter(Boolean).join(' · ')}>
        <ol className="col gap2">
          {day.items.map(item => <li key={item.id} className="row">
            <Thumb item={lookup(item.name)} size={44}/>
            <span className="grow wrap">{item.name}</span>
            <span className="num muted" style={{fontSize: 18, flex: 'none'}}>{item.sets} × {item.reps}</span>
          </li>)}
        </ol>
      </Disclosure>)}
    </div>
    <p className="caption mt4">После добавления программу можно менять как угодно: дни, упражнения, подходы.</p>
  </Sheet>
}

export default function Templates() {
  const [category, setCategory] = useState('')
  const [goal, setGoal] = useState('')
  const [all, setAll] = useState(false)
  const [selected, setSelected] = useState<Template | null>(null)
  const found = useMemo(() => filterTemplates(category, goal), [category, goal])
  // Цели, которые есть в выбранной категории: пустых сочетаний фильтров почти не бывает.
  const goals = useMemo(() => TEMPLATE_GOALS.filter(g => g === goal || filterTemplates(category, g).length), [category, goal])
  const shown = all || category || goal ? found : found.slice(0, SHORT_LIST)
  return <>
    <div className="col gap2">
      <div className="chips" role="group" aria-label="Категория программы">
        <button className="chip" aria-pressed={!category} onClick={() => setCategory('')}>Все</button>
        {TEMPLATE_CATEGORIES.map(c => <button key={c} className="chip" aria-pressed={category === c} onClick={() => setCategory(category === c ? '' : c)}>{c}</button>)}
      </div>
      <div className="chips" role="group" aria-label="Цель тренировок">
        <button className="chip" aria-pressed={!goal} onClick={() => setGoal('')}>Любая цель</button>
        {goals.map(g => <button key={g} className="chip" aria-pressed={goal === g} onClick={() => setGoal(goal === g ? '' : g)}>{g}</button>)}
      </div>
    </div>
    {found.length ? <ul className="list mt4">
      {shown.map(template => <li key={template.id}>
        <button className="item" onClick={() => setSelected(template)}>
          <Thumb item={lookup(template.cover)}/>
          <span className="grow"><span className="item-title wrap" style={{display: 'block'}}>{template.name}</span>
            <span className="item-sub" style={{display: 'block'}}>{template.goal} · {template.level.toLowerCase()} · {rhythm(template)}{template.equipment !== 'Зал' ? ' · ' + template.equipment.toLowerCase() : ''}</span></span>
          <Icon name="next" size={20} className="chev"/>
        </button>
      </li>)}
    </ul> : <Empty icon="filter" title="Подходящих шаблонов нет" text="Попробуй другую категорию или цель.">
      <button className="btn" onClick={() => { setCategory(''); setGoal('') }}>Сбросить фильтры</button>
    </Empty>}
    {shown.length < found.length && <button className="btn wide mt2" onClick={() => setAll(true)}>Показать все {TEMPLATES.length}</button>}
    <div className="mt4">
      <Disclosure title="Источники и методика" sub="На чём основаны шаблоны">
        <ul className="col gap2">
          {TEMPLATE_SOURCES.map(source => <li key={source.url}>
            <a className="row" style={{minHeight: 44}} href={source.url} target="_blank" rel="noopener noreferrer"><Icon name="link" size={18}/>{source.title}</a></li>)}
        </ul>
        <p className="caption mt2">Шаблоны — отправная точка, а не медицинская рекомендация. Подбирай нагрузку по самочувствию.</p>
      </Disclosure>
    </div>
    {selected && <Preview template={selected} onClose={() => setSelected(null)}/>}
  </>
}
