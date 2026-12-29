import {useCallback, useEffect, useMemo, useRef, useState, type CSSProperties} from 'react'
import {useApp, useList} from '../data/hooks'
import {addPhoto, removePhoto, usePhotoUrl} from '../data/photos'
import {isDate} from '../domain/legacy'
import {today, type Photo} from '../domain/types'
import {Icon} from '../ui/icons'
import {Confirm, count, Empty, fmtDate, fmtDateShort, Sheet, toast} from '../ui/kit'
import {back} from '../ui/router'
import './Photos.css'

type Item = Photo & {id: string}
const monthName = new Intl.DateTimeFormat('ru-RU', {month: 'long', year: 'numeric', timeZone: 'UTC'})
const monthOf = (date: string) => monthName.format(new Date(date.slice(0, 7) + '-01T00:00:00Z')).replace(' г.', '')

/** Картинка с устройства или сервера; если её нет офлайн — спокойная заглушка. */
function PhotoImg({mediaId, alt, className = ''}: {mediaId: string; alt: string; className?: string}) {
  const {store} = useApp()
  const source = usePhotoUrl(store, mediaId)
  const [failed, setFailed] = useState(false)
  useEffect(() => { setFailed(false) }, [source.url])
  if (source.loading) return <div className={'photos-ph ' + className} aria-hidden="true"/>
  if (!source.url || failed) return <div className={'photos-ph ' + className} role="img" aria-label={alt ? alt + ' — фото недоступно без сети' : 'Фото недоступно без сети'}>
    <Icon name="cloudOff" size={24}/><small>Нет на устройстве</small></div>
  return <img className={className} src={source.url} alt={alt} loading="lazy" decoding="async" draggable={false} onError={() => setFailed(true)}/>
}

const label = (photo: Item) => fmtDate(photo.date) + (photo.note ? ' · ' + photo.note : '')

function Viewer({photo, canCompare, onCompare, onClose}: {photo: Item; canCompare: boolean; onCompare: () => void; onClose: () => void}) {
  const {store} = useApp()
  const [note, setNote] = useState(photo.note || '')
  const [confirm, setConfirm] = useState(false)
  // Значение извне подхватывается при отрисовке: отложенный эффект мог затереть только что введённый текст.
  const [seen, setSeen] = useState(photo.note || '')
  if (seen !== (photo.note || '')) { setSeen(photo.note || ''); setNote(photo.note || '') }
  const save = (patch: Partial<Photo>) => store.update('photo', photo.id, draft => {
    Object.assign(draft, patch)
    if (!draft.note) delete draft.note
  })
  return <Sheet title={fmtDate(photo.date)} onClose={onClose} full
    tools={<button className="icon-btn" aria-label="Удалить фото" onClick={() => setConfirm(true)}><Icon name="trash" size={22}/></button>}>
    <div className="photos-view"><PhotoImg mediaId={photo.mediaId} alt={'Фото прогресса, ' + label(photo)}/></div>
    <div className="col gap4 mt4">
      <label className="field"><span>Дата снимка</span>
        <input className="input" type="date" value={photo.date} max={today()}
          onChange={event => { if (isDate(event.target.value) && event.target.value <= today()) save({date: event.target.value}) }}/></label>
      <label className="field"><span>Заметка</span>
        <input className="input" value={note} maxLength={200} placeholder="Например: спереди, утром" onChange={event => setNote(event.target.value)}
          onBlur={() => { if (note.trim() !== (photo.note || '')) save({note: note.trim()}) }}/></label>
      {canCompare && <button className="btn wide" onClick={onCompare}><Icon name="swap" size={20}/>Сравнить с другим фото</button>}
    </div>
    {confirm && <Confirm title="Удалить фото?" danger action="Удалить фото" onClose={() => setConfirm(false)}
      text="Фото удалится с этого устройства и с сервера. Вернуть его будет нельзя."
      onConfirm={() => { void removePhoto(store, photo.id); toast('Фото удалено'); onClose() }}/>}
  </Sheet>
}

/** «До и после» со шторкой: ползунок двигается пальцем, мышью и стрелками с клавиатуры. */
function Compare({photos, initial, onClose}: {photos: Item[]; initial?: string; onClose: () => void}) {
  // photos — от новых к старым: «до» по умолчанию самое старое, «после» — выбранное или самое новое.
  const [afterId, setAfterId] = useState(initial && initial !== photos[photos.length - 1].id ? initial : photos[0].id)
  const [beforeId, setBeforeId] = useState(photos[photos.length - 1].id)
  const [x, setX] = useState(50)
  const before = photos.find(p => p.id === beforeId) || photos[photos.length - 1]
  const after = photos.find(p => p.id === afterId) || photos[0]
  const options = photos.map((photo, i) => <option key={photo.id} value={photo.id}>{label(photo)}{photos.some((p, j) => j !== i && p.date === photo.date && p.note === photo.note) ? ` (№ ${photos.length - i})` : ''}</option>)
  const days = Math.round((Date.parse(after.date) - Date.parse(before.date)) / 86400000)
  return <Sheet title="До и после" onClose={onClose} full>
    <div className="photos-pick">
      <label className="field"><span>До</span><select className="select" value={before.id} onChange={event => setBeforeId(event.target.value)}>{options}</select></label>
      <label className="field"><span>После</span><select className="select" value={after.id} onChange={event => setAfterId(event.target.value)}>{options}</select></label>
    </div>
    <div className="compare mt4" style={{'--x': x + '%'} as CSSProperties}>
      <PhotoImg mediaId={before.mediaId} alt={'До: ' + label(before)}/>
      <PhotoImg mediaId={after.mediaId} alt={'После: ' + label(after)} className="after"/>
      <span className="photos-side" aria-hidden="true">До</span><span className="photos-side right" aria-hidden="true">После</span>
      <div className="handle"/>
      <input type="range" min={0} max={100} step={1} value={x} onChange={event => setX(Number(event.target.value))}
        aria-label="Граница между фото «до» и «после»" aria-valuetext={`Слева ${x}% фото «до»`}/>
    </div>
    <p className="caption mt2 center">{before.id === after.id ? 'Выбери два разных фото.'
      : days === 0 ? 'Снимки сделаны в один день.' : `Между снимками ${count(Math.abs(days), 'день', 'дня', 'дней')}. Двигай шторку пальцем или стрелками.`}</p>
  </Sheet>
}

export default function Photos() {
  const {store} = useApp()
  const list = useList('photo')
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [compare, setCompare] = useState<{initial?: string} | null>(null)
  const photos = useMemo<Item[]>(() => list.map(({id, data}) => ({...data, id})).sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)), [list])
  const months = useMemo(() => {
    const groups: {name: string; items: Item[]}[] = []
    for (const photo of photos) {
      const name = monthOf(photo.date)
      if (groups[groups.length - 1]?.name === name) groups[groups.length - 1].items.push(photo)
      else groups.push({name, items: [photo]})
    }
    return groups
  }, [photos])
  const current = photos.find(photo => photo.id === open)
  // Стабильная ссылка: лист не должен перехватывать фокус при каждой правке даты.
  const closeViewer = useCallback(() => setOpen(null), [])

  const add = async (files: File[]) => {
    if (!files.length) return
    let added = 0, problem = ''
    for (const [i, file] of files.entries()) {
      setBusy(files.length > 1 ? `Сохраняем ${i + 1} из ${files.length}…` : 'Сохраняем фото…')
      try { await addPhoto(store, file, today()); added++ }
      catch (error) { problem = error instanceof Error ? error.message : 'Не удалось добавить фото.' }
    }
    setBusy('')
    if (added) toast(added === 1 ? 'Фото добавлено. Дату и заметку можно изменить, открыв его.' : `Добавлено: ${count(added, 'фото', 'фото', 'фото')}`)
    if (problem) toast(added ? `Часть файлов не добавлена. ${problem}` : problem)
  }
  const pick = <button className="btn primary" disabled={!!busy} onClick={() => input.current?.click()}><Icon name="camera" size={20}/>{busy || 'Добавить фото'}</button>

  return <div className="page">
    <button className="back" onClick={() => back('/profile')}><Icon name="back" size={20}/>Профиль</button>
    <header className="page-head"><h1 className="h1">Фото прогресса</h1>
      <div className="page-tools">{photos.length > 1 && <button className="btn sm" onClick={() => setCompare({})}><Icon name="swap" size={18}/>До и после</button>}</div></header>
    <input ref={input} type="file" accept="image/*" multiple hidden
      onChange={event => { const files = [...(event.target.files || [])]; event.target.value = ''; void add(files) }}/>

    <p className="banner info"><Icon name="lock" size={20}/><span>Фото приватные: они хранятся на твоём сервере и видны только в твоём аккаунте. Никто другой, включая других пользователей приложения, их не увидит.</span></p>

    {!photos.length ? <Empty icon="camera" title="Фото пока нет" text="Снимай в одном и том же месте и при одном свете — так изменения заметнее. Перед отправкой фото уменьшается, чтобы не занимать место.">{pick}</Empty>
    : <>
      <div className="row-b mt4"><span className="caption">{count(photos.length, 'фото', 'фото', 'фото')}</span>{pick}</div>
      {months.map(month => <section key={month.name} className="section" aria-label={month.name}>
        <div className="section-head"><h2 className="h3 photos-month">{month.name}</h2></div>
        <div className="photos">
          {month.items.map(photo => <button key={photo.id} onClick={() => setOpen(photo.id)}>
            <PhotoImg mediaId={photo.mediaId} alt=""/><span>{fmtDateShort(photo.date)}</span><span className="sr-only">. Открыть фото: {label(photo)}</span></button>)}
        </div>
      </section>)}
    </>}

    {current && !compare && <Viewer photo={current} canCompare={photos.length > 1} onClose={closeViewer} onCompare={() => setCompare({initial: current.id})}/>}
    {compare && photos.length > 1 && <Compare photos={photos} initial={compare.initial} onClose={() => setCompare(null)}/>}
  </div>
}
