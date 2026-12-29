// Библиотека упражнений: поиск и фильтры по каталогу, карточка упражнения, свои упражнения.
import {useMemo, useState} from 'react'
import {toggleFavorite} from '../data/actions'
import {useApp, useWorkouts} from '../data/hooks'
import {byIdentity, equipmentLabels, exerciseImage, type CatalogItem} from '../domain/exerciseDatabase'
import {exerciseHistory} from '../domain/metrics'
import {today} from '../domain/types'
import {Icon} from '../ui/icons'
import {count, fmt, fmtAgo, Sheet, Switch} from '../ui/kit'
import {back, go} from '../ui/router'
import {ExerciseFilters, ExerciseList, Thumb, useExerciseFilter} from '../workout/Picker'
import {CustomExerciseSheet, DeleteCustomExercise, MODE_LABELS} from './CustomExercise'
import './Library.css'

const isCustom = (item: CatalogItem) => item.id.startsWith('personal-')

function Photo({src, alt}: {src: string; alt: string}) {
  const [failed, setFailed] = useState(false)
  if (failed) return null
  return <img src={exerciseImage(src)} alt={alt} loading="lazy" decoding="async" onError={() => setFailed(true)}/>
}

function Details({item, favorite, onClose, onEdit, onDelete}: {item: CatalogItem; favorite: boolean; onClose: () => void; onEdit: () => void; onDelete: () => void}) {
  const {store} = useApp()
  const workouts = useWorkouts()
  const history = useMemo(() => exerciseHistory(workouts, item.id), [workouts, item.id])
  const custom = isCustom(item)
  return <Sheet title={item.name} onClose={onClose} tools={
    <button className="icon-btn" aria-pressed={favorite} aria-label={favorite ? 'Убрать из избранного' : 'В избранное'} onClick={() => void toggleFavorite(store, item.id)}>
      <Icon name="star" fill={favorite ? 'var(--gold-fill)' : 'none'} stroke={favorite ? 'var(--gold-fill)' : 'currentColor'}/></button>}>
    {item.english && <p className="caption" lang="en">{item.english}</p>}
    {item.images.length > 0
      ? <div className="library-photos mt4">{item.images.slice(0, 2).map((src, i) => <Photo key={src} src={src} alt={i ? 'Конечное положение' : 'Исходное положение'}/>)}</div>
      : <p className="well small mt4">{custom ? 'Это твоё упражнение — фото для него нет.' : 'Для этого упражнения нет фото. Технику можно посмотреть в видео.'}</p>}
    <dl className="library-facts mt4">
      <dt>Основная группа</dt><dd>{item.primary}</dd>
      <dt>Также работают</dt><dd>{item.secondary.length ? item.secondary.join(', ') : '—'}</dd>
      <dt>Оборудование</dt><dd>{equipmentLabels[item.equipment] || 'Другое'}</dd>
      <dt>Запись</dt><dd>{MODE_LABELS[item.mode] || MODE_LABELS.strength}</dd>
    </dl>
    <p className="mt4">{history.length
      ? <>В твоих тренировках — <b>{count(history.length, 'раз', 'раза', 'раз')}</b>, последний — {fmtAgo(history[0].workout.date, today())}.</>
      : <span className="muted">В твоих тренировках этого упражнения ещё не было.</span>}</p>
    <div className="col gap2 mt4">
      <button className="btn wide" onClick={() => { onClose(); go('/exercise/' + encodeURIComponent(item.id)) }}><Icon name="chart" size={20}/>История и графики</button>
      <a className="btn wide" target="_blank" rel="noopener noreferrer"
        href={'https://www.youtube.com/results?search_query=' + encodeURIComponent((item.english || item.name) + ' техника выполнения')}><Icon name="play" size={20}/>Найти видео на YouTube</a>
      <button className="btn wide" aria-pressed={favorite} onClick={() => void toggleFavorite(store, item.id)}>
        <Icon name="star" size={20} fill={favorite ? 'var(--gold-fill)' : 'none'} stroke={favorite ? 'var(--gold-fill)' : 'currentColor'}/>{favorite ? 'Убрать из избранного' : 'Добавить в избранное'}</button>
      {custom && <div className="btn-row">
        <button className="btn" onClick={onEdit}><Icon name="edit" size={20}/>Изменить</button>
        <button className="btn danger" onClick={onDelete}><Icon name="trash" size={20}/>Удалить</button>
      </div>}
    </div>
  </Sheet>
}

export default function Library(_props: {id?: string}) {
  const {store} = useApp()
  const filter = useExerciseFilter()
  const [photos, setPhotos] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [form, setForm] = useState<null | {id?: string; name?: string}>(null)
  const [remove, setRemove] = useState<string | null>(null)
  const items = useMemo(() => photos ? filter.items.filter(item => item.images.length > 0) : filter.items, [filter.items, photos])
  // filter.items в зависимостях: после правки своего упражнения карточка показывает свежие данные.
  const shown = useMemo(() => (open ? byIdentity(open) : undefined), [open, filter.items])   // eslint-disable-line react-hooks/exhaustive-deps
  const filtered = !!(filter.query.trim() || filter.muscle || filter.equipment || photos || filter.tab !== 'all')
  const reset = () => { filter.setQuery(''); filter.setMuscle(''); filter.setEquipment(''); filter.setTab('all'); setPhotos(false) }
  const create = () => setForm({name: filter.query.trim()})

  return <div className="page">
    <button className="back" onClick={() => back('/plans')}><Icon name="back" size={20}/>Программы</button>
    <header className="page-head">
      <h1 className="h1">Упражнения</h1>
      <div className="page-tools"><button className="btn" onClick={create}><Icon name="plus" size={20}/>Своё упражнение</button></div>
    </header>

    <div className="library-cols">
      <aside className="library-side" aria-label="Поиск и фильтры">
        <ExerciseFilters filter={filter}/>
        <div className="row-b mt2" style={{minHeight: 48}}>
          <span>Только с фото</span>
          <Switch label="Только с фото" checked={photos} onChange={setPhotos}/>
        </div>
      </aside>

      <section aria-label="Результаты">
        <div className="row-b" style={{minHeight: 40}}>
          <p className="caption" role="status">{items.length ? `Найдено: ${fmt(items.length)}` : 'Ничего не найдено'}</p>
          {filtered && <button className="btn ghost sm" onClick={reset}>Сбросить фильтры</button>}
        </div>
        {filter.tab === 'mine' && !items.length && !filter.query.trim() && !filter.muscle && !filter.equipment
          ? <div className="empty"><Icon name="barbell" size={40}/><h3 className="h3">Своих упражнений пока нет</h3>
            <p>Добавь упражнение, которого нет в каталоге: редкий тренажёр или свою вариацию. Оно будет работать как остальные — в программах, тренировках и статистике.</p>
            <button className="btn primary" onClick={create}><Icon name="plus" size={20}/>Добавить своё упражнение</button></div>
          : <ExerciseList items={items} render={item => {
            const favorite = filter.favorites.includes(item.id)
            return <div key={item.id} className="row" style={{padding: '8px 0'}}>
              <button className="row grow" style={{textAlign: 'left', minHeight: 56}} onClick={() => setOpen(item.id)}>
                <Thumb item={item}/>
                <span className="grow"><span className="item-title wrap" style={{display: 'block'}}>{item.name}</span>
                  <span className="item-sub">{item.primary} · {equipmentLabels[item.equipment] || 'Другое'}{isCustom(item) ? ' · моё' : ''}</span></span>
              </button>
              <button className="icon-btn" aria-label={favorite ? `Убрать «${item.name}» из избранного` : `Добавить «${item.name}» в избранное`} aria-pressed={favorite}
                onClick={() => void toggleFavorite(store, item.id)}>
                <Icon name="star" size={22} fill={favorite ? 'var(--gold-fill)' : 'none'} stroke={favorite ? 'var(--gold-fill)' : 'currentColor'}/>
              </button>
            </div>
          }}/>}
        {!items.length && filter.query.trim() && <div className="center">
          <button className="btn primary" onClick={create}><Icon name="plus" size={20}/>Добавить «{filter.query.trim().slice(0, 40)}» как своё</button></div>}
      </section>
    </div>

    {shown && !form && !remove && <Details item={shown} favorite={filter.favorites.includes(shown.id)} onClose={() => setOpen(null)}
      onEdit={() => setForm({id: shown.id})} onDelete={() => setRemove(shown.id)}/>}
    {form && <CustomExerciseSheet id={form.id} name={form.name} onClose={() => setForm(null)}
      onSaved={id => { if (!form.id) { filter.setQuery(''); setOpen(id) } }}/>}
    {remove && <DeleteCustomExercise id={remove} onClose={() => setRemove(null)} onDeleted={() => setOpen(null)}/>}
  </div>
}
