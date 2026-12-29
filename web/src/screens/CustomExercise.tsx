// Своё упражнение: создание, правка и удаление. Запись вида `exercise` с id `personal-<uuid>`.
import {useState} from 'react'
import {setPref, useApp, useList, usePref} from '../data/hooks'
import type {Store} from '../data/store'
import {equipmentLabels, lookup, normalize} from '../domain/exerciseDatabase'
import {MUSCLES} from '../domain/metrics'
import {uid, type CustomExercise, type Mode} from '../domain/types'
import {Confirm, Sheet, toast} from '../ui/kit'

export const MODE_LABELS: Record<Mode, string> = {strength: 'Вес и повторения', body: 'Свой вес', cardio: 'Кардио', time: 'На время', interval: 'Интервалы'}

/** После переименования обновляет название в программах и тренировках — история привязана к exerciseId и не рвётся. */
function rename(store: Store, exerciseId: string, from: string, to: string) {
  const changes: {kind: 'plan' | 'workout'; id: string; data: unknown}[] = []
  for (const {id, data} of store.list('plan')) {
    if (!data.days.some(day => day.items.some(item => item.exerciseId === exerciseId || item.alternate === from))) continue
    changes.push({kind: 'plan', id, data: {...data, days: data.days.map(day => ({...day, items: day.items.map(item => ({
      ...item, ...(item.exerciseId === exerciseId ? {name: to} : {}), ...(item.alternate === from ? {alternate: to} : {}),
    }))}))}})
  }
  for (const {id, data} of store.list('workout')) {
    if (!data.items.some(item => item.exerciseId === exerciseId)) continue
    changes.push({kind: 'workout', id, data: {...data, items: data.items.map(item => item.exerciseId === exerciseId ? {...item, name: to} : item)}})
  }
  if (changes.length) void store.putMany(changes)
}

export function CustomExerciseSheet({id, name = '', onClose, onSaved}: {id?: string; name?: string; onClose: () => void; onSaved?: (id: string) => void}) {
  const {store} = useApp()
  const existing = useList('exercise').find(x => x.id === id)?.data
  const [title, setTitle] = useState(existing?.name ?? name)
  const [primary, setPrimary] = useState(existing?.primary ?? 'Грудь')
  const [secondary, setSecondary] = useState<string[]>(existing?.secondary ?? [])
  const [equipment, setEquipment] = useState(existing?.equipment ?? 'machine')
  const [mode, setMode] = useState<Mode>(existing?.mode ?? 'strength')
  const clean = title.trim().replace(/\s+/g, ' ')
  const found = clean ? lookup(clean) : undefined
  const duplicate = found && found.id !== id ? found : undefined
  const valid = !!normalize(clean) && !duplicate
  const save = () => {
    if (!valid) return
    const data: CustomExercise = {name: clean, primary, secondary: secondary.filter(m => m !== primary), equipment, mode}
    const target = id || 'personal-' + uid()
    void store.put('exercise', target, data)
    if (existing && existing.name !== clean) rename(store, target, existing.name, clean)
    toast(existing ? 'Упражнение обновлено' : 'Упражнение добавлено в каталог')
    onSaved?.(target)
    onClose()
  }
  return <Sheet title={existing ? 'Изменить упражнение' : 'Своё упражнение'} onClose={onClose} footer={
    <button className="btn primary wide" disabled={!valid} onClick={save}>Сохранить упражнение</button>}>
    <div className="col gap4">
      <label className="field"><span>Название</span>
        <input className="input" value={title} maxLength={90} placeholder="Например, жим в тренажёре № 7" autoComplete="off" autoFocus={!existing}
          aria-invalid={!!duplicate} onChange={event => setTitle(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') save() }}/></label>
      {duplicate && <p className="banner" role="alert">Такое упражнение уже есть{duplicate.id.startsWith('personal-') ? ' среди твоих' : ' в каталоге'}: «{duplicate.name}». Выбери другое название или пользуйся существующим.</p>}
      <label className="field"><span>Основная группа мышц</span>
        <select className="select" value={primary} onChange={event => setPrimary(event.target.value)}>
          {MUSCLES.map(m => <option key={m} value={m}>{m}</option>)}</select></label>
      <div><div className="label" style={{marginBottom: 6}}>Дополнительные мышцы</div>
        <div className="chips wrap" role="group" aria-label="Дополнительные мышцы">
          {MUSCLES.filter(m => m !== primary).map(m => <button key={m} className="chip" aria-pressed={secondary.includes(m)}
            onClick={() => setSecondary(secondary.includes(m) ? secondary.filter(x => x !== m) : [...secondary, m])}>{m}</button>)}
        </div></div>
      <label className="field"><span>Оборудование</span>
        <select className="select" value={equipment} onChange={event => setEquipment(event.target.value)}>
          {Object.entries(equipmentLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label className="field"><span>Как записывать</span>
        <select className="select" value={mode} onChange={event => setMode(event.target.value as Mode)}>
          {(Object.keys(MODE_LABELS) as Mode[]).map(key => <option key={key} value={key}>{MODE_LABELS[key]}</option>)}</select></label>
      <p className="caption">{existing
        ? 'Новое название появится в программах и прошлых тренировках — история и рекорды сохранятся.'
        : 'Упражнение появится в каталоге, редакторе программ и тренировках и синхронизируется между устройствами.'}</p>
    </div>
  </Sheet>
}

export function DeleteCustomExercise({id, onClose, onDeleted}: {id: string; onClose: () => void; onDeleted?: () => void}) {
  const {store} = useApp()
  const library = usePref('library')
  const existing = useList('exercise').find(x => x.id === id)?.data
  const plans = useList('plan').filter(p => !p.data.versionOf && p.data.days.some(day => day.items.some(item => item.exerciseId === id)))
  if (!existing) return null
  return <Confirm title="Удалить упражнение?" danger action="Удалить упражнение" onClose={onClose}
    text={<>«{existing.name}» исчезнет из каталога. Прошлые тренировки с ним останутся в истории.
      {plans.length ? ` Оно есть в программах: ${plans.map(p => p.data.name).join(', ')} — там останется название, но без группы мышц.` : ''}</>}
    onConfirm={() => {
      void store.put('exercise', id, null)
      if (library.favorites?.includes(id) || library.recent?.includes(id))
        void setPref(store, 'library', {favorites: (library.favorites || []).filter(x => x !== id), recent: (library.recent || []).filter(x => x !== id)})
      toast('Упражнение удалено', 'Вернуть', () => void store.put('exercise', id, existing))
      onDeleted?.()
    }}/>
}
