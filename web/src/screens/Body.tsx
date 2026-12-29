import {useMemo, useState} from 'react'
import {useApp, useList} from '../data/hooks'
import {isDate} from '../domain/legacy'
import {today, type Body} from '../domain/types'
import {Icon} from '../ui/icons'
import {Empty, fmt, fmtAgo, fmtDate, LineChart, NumberField, Sheet, toast} from '../ui/kit'
import {back} from '../ui/router'
import './Body.css'

type Metric = Exclude<keyof Body, 'date'>
const METRICS: {key: Metric; label: string; unit: string}[] = [
  {key: 'weight', label: 'Вес', unit: 'кг'}, {key: 'chest', label: 'Грудь', unit: 'см'}, {key: 'waist', label: 'Талия', unit: 'см'},
  {key: 'hips', label: 'Бёдра', unit: 'см'}, {key: 'arm', label: 'Бицепс', unit: 'см'}, {key: 'thigh', label: 'Бедро', unit: 'см'},
  {key: 'calf', label: 'Икра', unit: 'см'},
]
const LIMIT = 8
const filled = (entry: Partial<Body>) => METRICS.filter(metric => entry[metric.key] != null)
const summary = (entry: Body) => filled(entry).map(metric => `${metric.label.toLowerCase()} ${fmt(entry[metric.key])} ${metric.unit}`).join(' · ')

/** Добавление и правка замера. При добавлении на дату, где замер уже есть, поля дополняют его. */
function Editor({edit, onClose}: {edit?: Body; onClose: () => void}) {
  const {store} = useApp()
  const [date, setDate] = useState(edit?.date || today())
  const [values, setValues] = useState<Partial<Body>>(edit || {})
  const existing = !edit && isDate(date) ? store.get('body', date) : undefined
  const valid = isDate(date) && date <= today() && filled(values).length > 0
  const save = () => {
    const clean: Body = {...(existing || {}), date}
    for (const metric of METRICS) if (values[metric.key] != null) clean[metric.key] = values[metric.key]
    void store.put('body', date, clean)
    toast(edit ? 'Замер обновлён' : existing ? 'Замер дополнен' : 'Замер сохранён')
    onClose()
  }
  return <Sheet title={edit ? `Замер · ${fmtDate(edit.date)}` : 'Новый замер'} onClose={onClose}
    footer={<button className="btn primary lg wide" disabled={!valid} onClick={save}>Сохранить замер</button>}>
    {!edit && <label className="field"><span>Дата</span>
      <input className="input" type="date" value={date} max={today()} onChange={event => setDate(event.target.value)}/></label>}
    {existing && <p className="banner info mt4"><Icon name="info" size={20}/><span>На эту дату уже есть замер: {summary(existing) || 'без значений'}. Новые значения дополнят его.</span></p>}
    <div className="body-grid mt4">
      {METRICS.map(metric => <NumberField key={metric.key} label={metric.label} unit={metric.unit} value={values[metric.key]}
        placeholder={existing?.[metric.key] != null ? fmt(existing[metric.key]) : '—'}
        onChange={value => setValues(current => ({...current, [metric.key]: value && value > 0 ? value : undefined}))}/>)}
    </div>
    <p className="caption mt4">Все поля необязательные — заполни то, что измерил. Чтобы сравнение было честным, измеряй в одно и то же время и в одних местах.</p>
  </Sheet>
}

export default function BodyScreen() {
  const {store} = useApp()
  const list = useList('body')
  const [metric, setMetric] = useState<Metric>('weight')
  const [editor, setEditor] = useState<{edit?: Body} | null>(null)
  const [all, setAll] = useState(false)
  const now = today()
  const entries = useMemo(() => list.map(({id, data}) => ({...data, date: id})).sort((a, b) => b.date.localeCompare(a.date)), [list])
  const current = METRICS.find(m => m.key === metric)!
  const points = useMemo(() => entries.filter(entry => entry[metric] != null).map(entry => ({x: entry.date, y: entry[metric]!})).reverse(), [entries, metric])
  const latest = useMemo(() => METRICS.flatMap(m => {
    const [last, previous] = entries.filter(entry => entry[m.key] != null)
    return last ? [{...m, last, previous}] : []
  }), [entries])
  const remove = (entry: Body) => {
    void store.put('body', entry.date, null)
    toast('Замер удалён', 'Вернуть', () => void store.put('body', entry.date, entry))
  }

  return <div className="page">
    <button className="back" onClick={() => back('/profile')}><Icon name="back" size={20}/>Профиль</button>
    <header className="page-head"><h1 className="h1">Замеры тела</h1>
      <div className="page-tools">{entries.length > 0 && <button className="btn primary sm" onClick={() => setEditor({})}><Icon name="plus" size={18}/>Замер</button>}</div></header>

    {!entries.length ? <Empty icon="ruler" title="Замеров пока нет" text="Записывай вес и обхваты раз в неделю или две — на графике будет видно, куда всё движется.">
      <button className="btn primary" onClick={() => setEditor({})}>Добавить первый замер</button></Empty>
    : <div className="cols">
      <div>
        <section aria-label="График">
          <div className="chips" role="group" aria-label="Показатель">
            {METRICS.map(m => <button key={m.key} className="chip" aria-pressed={metric === m.key} onClick={() => setMetric(m.key)}>{m.label}</button>)}
          </div>
          <div className="panel tight mt4">
            {points.length ? <LineChart points={points} unit={current.unit}/>
              : <p className="caption" style={{padding: '24px 0'}}>Для показателя «{current.label.toLowerCase()}» пока нет значений. Добавь его в следующий замер.</p>}
            {points.length === 1 && <p className="caption">Одна точка — после второго замера появится линия.</p>}
          </div>
        </section>

        <section className="section" aria-label="Последние значения">
          <div className="section-head"><h2 className="h2">Сейчас</h2></div>
          <div className="body-latest">
            {latest.map(({key, label, unit, last, previous}) => {
              const diff = previous ? Math.round((last[key]! - previous[key]!) * 10) / 10 : 0
              return <button key={key} className="body-cell" aria-pressed={metric === key} onClick={() => setMetric(key)}>
                <span className="stat-value">{fmt(last[key])}<small>{unit}</small></span>
                <span className="stat-label">{label} · {fmtAgo(last.date, now)}</span>
                {/* Изменения тела не оцениваются как «хорошо» или «плохо» — только факт. */}
                <span className="delta dim">{!previous ? 'первый замер' : diff === 0 ? 'без изменений' : `${diff > 0 ? '+' : '−'}${fmt(Math.abs(diff))} ${unit} с ${fmtDate(previous.date)}`}</span>
              </button>
            })}
          </div>
        </section>
      </div>

      <div><section className="section" aria-label="История замеров">
        <div className="section-head"><h2 className="h2">История</h2>
          {entries.length > LIMIT && <button onClick={() => setAll(!all)}>{all ? 'Свернуть' : `Показать все (${entries.length})`}</button>}</div>
        <ul className="list">
          {(all ? entries : entries.slice(0, LIMIT)).map(entry => <li key={entry.date} className="item">
            <span className="grow"><span className="item-title" style={{display: 'block'}}>{fmtDate(entry.date)}</span>
              <span className="item-sub wrap" style={{display: 'block'}}>{summary(entry) || 'Без значений'}</span></span>
            <button className="icon-btn" aria-label={`Изменить замер за ${fmtDate(entry.date)}`} onClick={() => setEditor({edit: entry})}><Icon name="edit" size={20}/></button>
            <button className="icon-btn" aria-label={`Удалить замер за ${fmtDate(entry.date)}`} onClick={() => remove(entry)}><Icon name="trash" size={20}/></button>
          </li>)}
        </ul>
      </section></div>
    </div>}

    {editor && <Editor edit={editor.edit} onClose={() => setEditor(null)}/>}
  </div>
}
