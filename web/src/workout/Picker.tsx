// Выбор упражнений: поиск на двух языках, фильтры, недавние и избранные, множественный выбор.
import {useDeferredValue, useEffect, useMemo, useRef, useState} from 'react'
import {toggleFavorite, touchRecent} from '../data/actions'
import {useApp, useList, usePref} from '../data/hooks'
import {allExercises, equipmentLabels, exerciseImage, matchesExercise, type CatalogItem} from '../domain/exerciseDatabase'
import {MUSCLES} from '../domain/metrics'
import {Icon} from '../ui/icons'
import {Empty, Seg, Sheet} from '../ui/kit'

const PAGE = 40
type Tab = 'all' | 'recent' | 'fav' | 'mine'

export function Thumb({item, size = 52}: {item?: CatalogItem; size?: number}) {
  const [failed, setFailed] = useState(false)
  const src = item?.images[0]
  if (!src || failed) return <span className="ex-thumb ph" style={{width: size, height: size}}><Icon name="barbell" size={22}/></span>
  return <img className="ex-thumb" style={{width: size, height: size}} src={exerciseImage(src)} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)}/>
}

export function useExerciseFilter() {
  const [query, setQuery] = useState('')
  const [muscle, setMuscle] = useState('')
  const [equipment, setEquipment] = useState('')
  const [tab, setTab] = useState<Tab>('all')
  const library = usePref('library')
  const custom = useList('exercise')
  const deferred = useDeferredValue(query)
  const items = useMemo(() => {
    const favorites = new Set(library.favorites), recent = library.recent || []
    let list = allExercises()
    if (tab === 'fav') list = list.filter(x => favorites.has(x.id))
    else if (tab === 'mine') list = list.filter(x => x.id.startsWith('personal-'))
    else if (tab === 'recent') list = recent.map(id => list.find(x => x.id === id)).filter((x): x is CatalogItem => !!x)
    if (muscle) list = list.filter(x => x.primary === muscle)
    if (equipment) list = list.filter(x => x.equipment === equipment)
    if (deferred.trim()) list = list.filter(x => matchesExercise(x.name, deferred))
    return list
    // custom в зависимостях: после добавления своего упражнения список пересобирается
  }, [deferred, muscle, equipment, tab, library.favorites, library.recent, custom])
  return {query, setQuery, muscle, setMuscle, equipment, setEquipment, tab, setTab, items, favorites: library.favorites || []}
}

export function ExerciseFilters({filter}: {filter: ReturnType<typeof useExerciseFilter>}) {
  return <div className="col gap2">
    <label className="search"><span className="sr">Поиск упражнения</span><Icon name="search" size={20}/>
      <input className="input" type="search" inputMode="search" enterKeyHint="search" autoComplete="off" placeholder="Жим, bench press, хаммер…"
        value={filter.query} onChange={event => filter.setQuery(event.target.value)}/></label>
    <Seg label="Раздел" value={filter.tab} onChange={filter.setTab} options={[['all', 'Все'], ['recent', 'Недавние'], ['fav', 'Избранные'], ['mine', 'Мои']]}/>
    <div className="chips" role="group" aria-label="Группа мышц">
      {MUSCLES.map(m => <button key={m} className="chip" aria-pressed={filter.muscle === m} onClick={() => filter.setMuscle(filter.muscle === m ? '' : m)}>{m}</button>)}
    </div>
    <div className="chips" role="group" aria-label="Оборудование">
      {Object.entries(equipmentLabels).map(([key, label]) => <button key={key} className="chip" aria-pressed={filter.equipment === key} onClick={() => filter.setEquipment(filter.equipment === key ? '' : key)}>{label}</button>)}
    </div>
  </div>
}

/** Список с подгрузкой порциями: 1081 упражнение не рисуется разом. */
export function ExerciseList({items, render}: {items: CatalogItem[]; render: (item: CatalogItem) => React.ReactNode}) {
  const [limit, setLimit] = useState(PAGE)
  const sentinel = useRef<HTMLDivElement>(null)
  useEffect(() => { setLimit(PAGE) }, [items])
  useEffect(() => {
    const node = sentinel.current
    if (!node) return
    const observer = new IntersectionObserver(entries => { if (entries[0].isIntersecting) setLimit(n => n + PAGE) }, {rootMargin: '400px'})
    observer.observe(node)
    return () => observer.disconnect()
  }, [items, limit])
  if (!items.length) return <Empty icon="search" title="Ничего не найдено" text="Попробуй другое название или сними фильтры. Своё упражнение можно добавить в разделе «Программы → Библиотека упражнений»."/>
  return <>
    <div className="plain-list">{items.slice(0, limit).map(render)}</div>
    {limit < items.length && <div ref={sentinel} style={{height: 1}}/>}
  </>
}

export default function Picker({title = 'Упражнения', multiple = true, action = 'Добавить', onPick, onClose}: {
  title?: string; multiple?: boolean; action?: string; onPick: (names: string[]) => void; onClose: () => void
}) {
  const {store} = useApp()
  const filter = useExerciseFilter()
  const [picked, setPicked] = useState<string[]>([])
  const done = (names: string[]) => { void touchRecent(store, names); onPick(names); onClose() }
  return <Sheet title={title} onClose={onClose} full footer={multiple
    ? <button className="btn primary lg wide" disabled={!picked.length} onClick={() => done(picked)}>{picked.length ? `${action}: ${picked.length}` : 'Выбери упражнения'}</button>
    : undefined}>
    <ExerciseFilters filter={filter}/>
    <div className="mt2">
      <ExerciseList items={filter.items} render={item => {
        const on = picked.includes(item.name)
        return <div key={item.id} className="row" style={{padding: '8px 0'}}>
          <button className="row grow" style={{textAlign: 'left', minHeight: 56}} aria-pressed={multiple ? on : undefined}
            onClick={() => multiple ? setPicked(on ? picked.filter(n => n !== item.name) : [...picked, item.name]) : done([item.name])}>
            <Thumb item={item}/>
            <span className="grow"><span className="item-title wrap" style={{display: 'block'}}>{item.name}</span>
              <span className="item-sub">{item.primary} · {equipmentLabels[item.equipment] || 'Другое'}</span></span>
            {multiple && <span className={'mark' + (on ? ' on' : '')}><Icon name="check" size={16} strokeWidth={3}/></span>}
          </button>
          <button className="icon-btn" aria-label={filter.favorites.includes(item.id) ? 'Убрать из избранного' : 'В избранное'} aria-pressed={filter.favorites.includes(item.id)}
            onClick={() => void toggleFavorite(store, item.id)}>
            <Icon name="star" size={22} fill={filter.favorites.includes(item.id) ? 'var(--gold-fill)' : 'none'} stroke={filter.favorites.includes(item.id) ? 'var(--gold-fill)' : 'currentColor'}/>
          </button>
        </div>
      }}/>
    </div>
  </Sheet>
}
