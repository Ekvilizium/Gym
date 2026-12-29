import {useCallback, useEffect, useState} from 'react'
import {request} from '../data/api'
import {setPref, useApp, useList, usePref, useSync} from '../data/hooks'
import {signOut} from '../data/session'
import type {Copy} from '../data/store'
import type {SyncStatus} from '../data/sync'
import {KIND_LABEL} from '../domain/backup'
import {deviceName} from '../domain/device'
import {today} from '../domain/types'
import {Icon} from '../ui/icons'
import {Confirm, count, fmtAgo, NumberField, Row, Sheet, toast} from '../ui/kit'
import {go} from '../ui/router'
import {GoogleButton} from './Auth'
import {download, fmtMoment, useOnline} from './download'
import {ReleasesSheet} from './Releases'

type Device = {id: string; agent: string | null; created_at: string; seen_at: string; current: boolean}

function syncWords(status: SyncStatus, verified: boolean): [string, string] {
  if (status.state === 'storage') return ['Не удалось записать на устройство', 'Похоже, закончилось место. Скачай резервную копию, чтобы ничего не потерять.']
  if (!verified || status.state === 'expired') return ['Нужен вход', 'Сеанс на сервере закончился. Дневник открыт с устройства; новые записи сохраняются здесь и отправятся после входа.']
  switch (status.state) {
    case 'synced': return ['Всё сохранено', 'Дневник на сервере совпадает с этим устройством.']
    case 'pending': return ['Ждёт отправки', 'Изменения сохранены на устройстве и скоро уйдут на сервер.']
    case 'syncing': return ['Идёт синхронизация', 'Отправляем изменения и забираем новые.']
    case 'offline': return ['Нет сети', 'Изменения хранятся на устройстве и отправятся, когда появится интернет.']
    default: return ['Сервер недоступен', 'Изменения в безопасности на устройстве. Повторим отправку автоматически.']
  }
}

/** Текстовое поле настройки: сохраняется при выходе из поля. */
function TextPref({label, value, placeholder, max, onSave}: {label: string; value: string; placeholder?: string; max: number; onSave: (value: string) => void}) {
  const [text, setText] = useState(value)
  // Значение извне (синхронизация) подхватывается при отрисовке, а не эффектом: отложенный эффект
  // после появления экрана мог затереть только что введённый текст.
  const [seen, setSeen] = useState(value)
  if (seen !== value) { setSeen(value); setText(value) }
  return <label className="field"><span>{label}</span>
    <input className="input" value={text} maxLength={max} placeholder={placeholder} onChange={event => setText(event.target.value)}
      onBlur={() => { if (text.trim() !== value) onSave(text.trim()) }}/></label>
}

function Devices() {
  const {verified} = useApp()
  const online = useOnline()
  const [list, setList] = useState<Device[] | null>(null)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const available = verified && online
  const load = useCallback(() => {
    setError('')
    request<{sessions: Device[]}>('sessions').then(result => setList(result.sessions), () => setError('Не удалось загрузить список устройств. Попробуй ещё раз.'))
  }, [])
  useEffect(() => { if (available) load() }, [available, load])
  const revoke = async () => {
    setBusy(true)
    try {
      const {revoked} = await request<{revoked: number}>('sessions/revoke')
      toast(revoked ? `Отключено: ${count(revoked, 'устройство', 'устройства', 'устройств')}` : 'Других устройств нет')
      load()
    } catch { toast('Не удалось выйти на других устройствах. Проверь связь и попробуй ещё раз.') }
    setBusy(false)
  }
  const others = list ? list.filter(device => !device.current).length : 0
  return <section className="section" aria-label="Устройства">
    <div className="section-head"><h2 className="h2">Устройства</h2>{available && error && <button onClick={load}>Повторить</button>}</div>
    {!available ? <p className="muted small">{verified ? 'Список устройств доступен, когда есть интернет.' : 'Список устройств появится после входа.'}</p>
      : error ? <p className="banner bad" role="alert">{error}</p>
      : !list ? <div className="skeleton" style={{height: 60}} aria-label="Загрузка"/>
      : <ul className="list">
        {list.map(device => <li key={device.id}><Row icon="lock" title={deviceName(device.agent)}
          sub={device.current ? `Вход ${fmtMoment(device.created_at)}` : `Был в сети ${fmtMoment(device.seen_at)} · вход ${fmtMoment(device.created_at)}`}
          right={device.current ? <span className="tag good">это устройство</span> : undefined}/></li>)}
      </ul>}
    <button className="btn wide mt4" disabled={!available || busy || (!!list && !others)} onClick={() => setConfirm(true)}>Выйти на остальных устройствах</button>
    {available && <p className="caption mt2" style={{minHeight: '1.4em'}}>{list && !others ? 'Аккаунт открыт только здесь.' : ''}</p>}
    {confirm && <Confirm title="Выйти на остальных устройствах?" action="Выйти на остальных" onClose={() => setConfirm(false)} onConfirm={() => void revoke()}
      text="На этом устройстве ты останешься в аккаунте. На остальных придётся войти заново; несинхронизированные записи там останутся на тех устройствах до входа."/>}
  </section>
}

function Copies() {
  const {store, sync} = useApp()
  const status = useSync()
  const [copies, setCopies] = useState<Copy[]>([])
  const [confirm, setConfirm] = useState(false)
  useEffect(() => {
    let live = true
    store.copies().then(list => { if (live) setCopies(list) }, () => {})
    return () => { live = false }
  }, [store, status.conflicts, status.lastSync])
  // Копии показаны — отметка о конфликтах больше не нужна.
  useEffect(() => { if (copies.length && status.conflicts) sync.dismissConflicts() }, [copies.length, status.conflicts, sync])
  if (!copies.length) return null
  const kinds = [...new Set(copies.map(copy => KIND_LABEL[copy.kind].toLowerCase()))].join(', ')
  return <section className="section" aria-label="Сохранённые копии">
    <div className="section-head"><h2 className="h2">Сохранённые копии ({copies.length})</h2></div>
    <div className="panel tight">
      <p className="small muted">Запись изменили на двух устройствах. В дневнике осталась версия с этого устройства, а другая сохранена здесь, чтобы ничего не пропало. Затронуто: {kinds}.</p>
      <div className="btn-row mt4">
        <button className="btn" onClick={() => download(`gym-copies-${today()}.json`, JSON.stringify({format: 'gym-next-copies', created: new Date().toISOString(),
          copies: copies.map(({kind, id, data, at, reason}) => ({kind, id, data, at: new Date(at).toISOString(), reason}))}, null, 1))}>
          <Icon name="download" size={20}/>Скачать копии</button>
        <button className="btn danger" onClick={() => setConfirm(true)}>Удалить копии</button>
      </div>
    </div>
    {confirm && <Confirm title="Удалить сохранённые копии?" danger action="Удалить копии" onClose={() => setConfirm(false)}
      text="Дневник не изменится — удалятся только отложенные версии записей с других устройств. Если сомневаешься, сначала скачай их."
      onConfirm={() => { void store.clearCopies(copies.map(copy => copy.key)); setCopies([]); sync.dismissConflicts(); toast('Копии удалены') }}/>}
  </section>
}

function DeleteAccount({onClose}: {onClose: () => void}) {
  const {user, verified} = useApp()
  const online = useOnline()
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const matches = typed.trim().toLowerCase() === user.email.toLowerCase()
  const remove = async () => {
    setBusy(true); setError('')
    try {
      await request('account/delete', {account: user.id, confirm: user.email})
      await signOut({wipe: true})
    } catch (reason) {
      setError(reason instanceof Error && reason.message ? reason.message + ' Аккаунт не удалён.' : 'Не удалось удалить аккаунт. Проверь связь и попробуй ещё раз.')
      setBusy(false)
    }
  }
  return <Sheet title="Удалить аккаунт?" onClose={onClose} footer={<div className="btn-row">
    <button className="btn" onClick={onClose}>Отмена</button>
    <button className="btn danger" disabled={!matches || busy || !online || !verified} onClick={() => void remove()}>{busy ? 'Удаляем…' : 'Удалить навсегда'}</button></div>}>
    <p className="muted">Тренировки, программы, замеры, питание и фото будут удалены с сервера и с этого устройства. Вернуть их будет нельзя. Если данные ещё пригодятся — сначала скачай резервную копию.</p>
    <button className="btn sm mt4" onClick={() => { onClose(); go('/backup') }}><Icon name="download" size={18}/>Открыть резервную копию</button>
    <label className="field mt6"><span>Чтобы подтвердить, введи адрес почты: {user.email}</span>
      <input className="input" type="email" autoComplete="off" autoCapitalize="none" spellCheck={false} value={typed} onChange={event => setTyped(event.target.value)}/></label>
    {(!online || !verified) && <p className="banner mt4"><Icon name="cloudOff" size={20}/><span>{online ? 'Сначала войди в аккаунт заново.' : 'Удалить аккаунт можно только с интернетом.'}</span></p>}
    {error && <p className="banner bad mt4" role="alert">{error}</p>}
  </Sheet>
}

export default function Profile() {
  const {store, sync, user, verified} = useApp()
  const status = useSync()
  const online = useOnline()
  const profile = usePref('profile')
  const body = useList('body')
  const photos = useList('photo')
  const [sheet, setSheet] = useState<'releases' | 'signin' | 'signout' | 'delete' | null>(null)
  const [authError, setAuthError] = useState('')
  const [title, detail] = syncWords(status, verified)
  const pending = status.pending
  const name = profile.name || user.name || ''
  const lastWeight = [...body].sort((a, b) => b.id.localeCompare(a.id)).find(entry => entry.data.weight)
  const leave = () => { void signOut() }
  // После входа лист закрывается сам.
  useEffect(() => { if (verified) setSheet(current => (current === 'signin' ? null : current)) }, [verified])

  return <div className="page">
    <header className="page-head"><h1 className="h1">Профиль</h1></header>

    <div className="cols">
      <div>
        <section className="panel" aria-label="Аккаунт">
          <div className="row">
            <span className="avatar" aria-hidden="true">{(name || user.email).trim().charAt(0).toUpperCase()}</span>
            <span className="grow"><b className="trunc" style={{display: 'block'}}>{name || 'Без имени'}</b><span className="small muted trunc" style={{display: 'block'}}>{user.email}</span></span>
          </div>
          <hr className="rule"/>
          <div className="row" style={{alignItems: 'flex-start'}} role="status">
            <span className="sync" data-state={verified ? status.state : 'expired'} style={{padding: 0, minHeight: 24}}><i/></span>
            <span className="grow">
              <b>{title}{pending > 0 ? ` · не отправлено: ${pending}` : ''}</b>
              <span className="small muted" style={{display: 'block'}}>{detail}</span>
              <span className="caption" style={{display: 'block', marginTop: 4}}>{status.lastSync ? `Последняя синхронизация — ${fmtMoment(status.lastSync)}` : 'Синхронизации с этого устройства ещё не было'}</span>
            </span>
          </div>
          <div className="btn-row mt4">
            {verified
              ? <button className="btn" disabled={!online || status.state === 'syncing'} onClick={() => { void sync.run().then(() => { const state = sync.getStatus().state; if (state === 'synced') toast('Всё сохранено на сервере') }) }}>
                  <Icon name="refresh" size={20}/>{status.state === 'syncing' ? 'Синхронизация…' : 'Синхронизировать сейчас'}</button>
              : <button className="btn ink" disabled={!online} onClick={() => setSheet('signin')}><Icon name="lock" size={20}/>Войти заново</button>}
          </div>
          {!online && <p className="caption mt2">Нет интернета — {verified ? 'синхронизация' : 'вход'} станет доступен, когда появится связь.</p>}
        </section>

        <section className="section" aria-label="Разделы">
          <div className="list">
            <Row icon="ruler" title="Замеры тела" sub={lastWeight ? `Последний вес — ${fmtAgo(lastWeight.id, today())}` : 'Вес и обхваты по датам'} onClick={() => go('/body')}/>
            <Row icon="camera" title="Фото прогресса" sub={photos.length ? count(photos.length, 'фото', 'фото', 'фото') : 'Приватная галерея и сравнение «до и после»'} onClick={() => go('/photos')}/>
            <Row icon="food" title="Питание" sub="Калории, белки, жиры, углеводы и вода" onClick={() => go('/nutrition')}/>
            <Row icon="settings" title="Настройки" sub="Тема, отдых, залы, цикл нагрузки" onClick={() => go('/settings')}/>
            <Row icon="archive" title="Резервная копия" sub="Скачать, восстановить, экспорт в CSV" onClick={() => go('/backup')}/>
            <Row icon="history" title="История обновлений" sub={`Версия ${__VERSION__}`} onClick={() => setSheet('releases')}/>
          </div>
        </section>
      </div>

      <div>
        <section className="section" aria-label="Личные данные">
          <div className="section-head"><h2 className="h2">Личные данные</h2></div>
          <div className="col gap4">
            <TextPref label="Имя" value={profile.name || ''} placeholder={user.name || 'Как к тебе обращаться'} max={80} onSave={value => void setPref(store, 'profile', {name: value || undefined})}/>
            <TextPref label="Цель" value={profile.goal || ''} placeholder="Например: жим 100 кг к лету" max={400} onSave={value => void setPref(store, 'profile', {goal: value || undefined})}/>
            <NumberField label="Рост" unit="см" value={profile.height} onChange={value => void setPref(store, 'profile', {height: value && value > 0 ? Math.min(260, value) : undefined})}/>
          </div>
        </section>

        <Copies/>
        <Devices/>

        <section className="section" aria-label="Выход и удаление">
          <div className="col">
            <button className="btn wide" onClick={() => (store.dirtyCount() > 0 ? setSheet('signout') : leave())}><Icon name="logout" size={20}/>Выйти</button>
            <button className="btn quiet wide" onClick={() => setSheet('delete')}>Удалить аккаунт</button>
          </div>
        </section>
      </div>
    </div>

    {sheet === 'releases' && <ReleasesSheet onClose={() => setSheet(null)}/>}
    {sheet === 'signin' && <Sheet title="Вход в Gym" onClose={() => setSheet(null)}>
      <div className="col gap4"><p className="muted small">Войди тем же аккаунтом Google ({user.email}) — записи с этого устройства отправятся на сервер.</p>
        <GoogleButton onError={setAuthError}/>{authError && <p className="banner bad" role="alert">{authError}</p>}</div>
    </Sheet>}
    {sheet === 'signout' && <Confirm title="Выйти из аккаунта?" action="Выйти" onClose={() => setSheet(null)} onConfirm={leave}
      text={`Не отправлено изменений: ${store.dirtyCount()}. Они останутся на этом устройстве и уйдут на сервер после следующего входа в этот же аккаунт здесь. На других устройствах их пока не будет.`}/>}
    {sheet === 'delete' && <DeleteAccount onClose={() => setSheet(null)}/>}
  </div>
}
