import {useState} from 'react'
import {setPref, useApp, usePref} from '../data/hooks'
import {disablePush, enablePush, usePushState} from '../data/push'
import {equipmentLabels} from '../domain/exerciseDatabase'
import {isDate} from '../domain/legacy'
import {baseGym, phase} from '../domain/planning'
import {shiftDate, today, type Gym, type OrderMode} from '../domain/types'
import {Icon} from '../ui/icons'
import {Confirm, fmt, fmtDate, NumberField, Row, Seg, Sheet, Switch, toast} from '../ui/kit'
import {back} from '../ui/router'
import {ReleasesSheet} from './Releases'
import {ReportSheet} from './Report'
import './Settings.css'

const REST_PRESETS = [60, 90, 120, 180]

/** Уведомление об окончании отдыха — единственный сигнал, который доходит до заблокированного iPhone. */
function PushRow() {
  const state = usePushState()
  const [busy, setBusy] = useState(false)
  if (state === 'unsupported') return null
  const sub = state === 'install' ? 'Работает в приложении с экрана «Домой»: «Поделиться» → «На экран „Домой“»'
    : state === 'denied' ? 'Уведомления запрещены. Разреши их для Gym в настройках телефона'
    : 'Приходит, когда отдых закончился, даже если экран заблокирован. В беззвучном режиме — вибрация'
  const change = async (on: boolean) => {
    if (busy) return
    setBusy(true)
    try {
      if (!on) await disablePush()
      else if (await enablePush() !== 'on') toast('Уведомления не разрешены. Включить их можно в настройках телефона.')
    } catch (error) { toast(error instanceof Error && error.message ? error.message : 'Не удалось включить уведомления. Проверь интернет.') }
    setBusy(false)
  }
  return <Row title="Уведомление в конце отдыха" sub={sub}
    right={state === 'install' || state === 'denied' ? undefined : <Switch label="Уведомление в конце отдыха" checked={state === 'on'} onChange={on => void change(on)}/>}/>
}
const PLATES = [25, 20, 15, 10, 5, 2.5, 1.25, 0.5]
const MODES: [OrderMode, string, string][] = [
  ['legacy', 'По дням недели с пропуском', 'Предлагается день, назначенный на сегодня. Пропущенный день сам не возвращается — его можно выбрать вручную.'],
  ['fixed', 'Строго по дням недели', 'Только день, назначенный на сегодня. В остальные дни — отдых.'],
  ['cycle', 'По кругу', 'Дни идут друг за другом независимо от дня недели: после первого — второй, и так далее.'],
  ['adaptive', 'С учётом пропусков', 'Сначала предлагается пропущенный за последние дни день, затем — день по расписанию.'],
]
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

function GymEditor({index, onClose}: {index: number | null; onClose: () => void}) {
  const {store} = useApp()
  const gyms = usePref('gyms')
  const list = gyms.list?.length ? gyms.list : [baseGym()]
  const current = clamp(gyms.current || 0, 0, list.length - 1)
  const [gym, setGym] = useState<Gym>(() => (index === null ? {...baseGym(), name: ''} : structuredClone(list[index])))
  const [confirm, setConfirm] = useState(false)
  const patch = (change: Partial<Gym>) => setGym(value => ({...value, ...change}))
  const toggle = <T,>(items: T[], item: T) => (items.includes(item) ? items.filter(x => x !== item) : [...items, item])
  const save = () => {
    const clean: Gym = {...gym, name: gym.name.trim().slice(0, 80) || 'Зал', plates: [...gym.plates].sort((a, b) => b - a), excluded: gym.excluded.trim()}
    const next = index === null ? [...list, clean] : list.map((item, i) => (i === index ? clean : item))
    void setPref(store, 'gyms', {list: next, current})
    toast(index === null ? 'Зал добавлен' : 'Зал сохранён')
    onClose()
  }
  const remove = () => {
    if (index === null || list.length < 2) return
    const removed = list[index]
    void setPref(store, 'gyms', {list: list.filter((_, i) => i !== index), current: index < current ? current - 1 : index === current ? 0 : current})
    toast(`Зал «${removed.name}» удалён`, 'Вернуть', () => {
      const now = (store.get('pref', 'gyms') as typeof gyms | undefined)?.list || []
      void setPref(store, 'gyms', {list: [...now, removed]})
    })
    onClose()
  }
  return <Sheet title={index === null ? 'Новый зал' : 'Зал'} onClose={onClose} full
    footer={<button className="btn primary lg wide" onClick={save}>{index === null ? 'Добавить зал' : 'Сохранить зал'}</button>}>
    <div className="col gap4">
      <label className="field"><span>Название</span>
        <input className="input" value={gym.name} maxLength={80} placeholder="Например: зал у дома" onChange={event => patch({name: event.target.value})}/></label>
      <div className="settings-grid">
        <NumberField label="Вес грифа" unit="кг" value={gym.bar} onChange={value => patch({bar: clamp(value ?? 20, 0, 50)})}/>
        <NumberField label="Шаг гантелей" unit="кг" value={gym.step} onChange={value => patch({step: clamp(value || 1, 0.5, 10)})}/>
        <NumberField label="Самые тяжёлые гантели" unit="кг" value={gym.max} onChange={value => patch({max: clamp(value || 50, 1, 150)})}/>
      </div>
      <div><div className="label">Какие блины есть</div>
        <div className="chips wrap mt2" role="group" aria-label="Доступные блины">
          {PLATES.map(plate => <button key={plate} className="chip" aria-pressed={gym.plates.includes(plate)} onClick={() => patch({plates: toggle(gym.plates, plate)})}>{fmt(plate)} кг</button>)}
        </div>
        <p className="caption mt2">По ним приложение раскладывает вес на штанге.</p></div>
      <div><div className="label">Оборудование для замен</div>
        <div className="chips wrap mt2" role="group" aria-label="Оборудование в зале">
          {Object.entries(equipmentLabels).map(([key, label]) => <button key={key} className="chip" aria-pressed={gym.equipment.includes(key)} onClick={() => patch({equipment: toggle(gym.equipment, key)})}>{label}</button>)}
        </div>
        <p className="caption mt2">{gym.equipment.length ? 'Замены упражнений будут подбираться только с отмеченным оборудованием.' : 'Ничего не отмечено — считаем, что в зале есть всё.'}</p></div>
      <label className="field"><span>Не предлагать в заменах</span>
        <input className="input" value={gym.excluded} maxLength={400} placeholder="Слова через запятую: смит, гакк" onChange={event => patch({excluded: event.target.value})}/></label>
      {index !== null && <button className="btn danger wide" disabled={list.length < 2} onClick={() => setConfirm(true)}><Icon name="trash" size={20}/>Удалить зал</button>}
      {index !== null && list.length < 2 && <p className="caption">Единственный зал удалить нельзя — он нужен для расчёта блинов и замен.</p>}
    </div>
    {confirm && <Confirm title={`Удалить зал «${gym.name || 'Зал'}»?`} danger action="Удалить зал" onClose={() => setConfirm(false)} onConfirm={remove}
      text="Записанные тренировки не изменятся. Настройки блинов и оборудования этого зала пропадут."/>}
  </Sheet>
}

function Cycle() {
  const {store} = useApp()
  const training = usePref('training')
  const [text, setText] = useState(training.cycle || '')
  // Значение извне подхватывается при отрисовке: отложенный эффект мог затереть только что введённый текст.
  const [seen, setSeen] = useState(training.cycle || '')
  if (seen !== (training.cycle || '')) { setSeen(training.cycle || ''); setText(training.cycle || '') }
  const date = today()
  const weeks = (training.cycle || '').split('\n').filter(line => line.trim())
  const now = phase(training, date)
  const upcoming = now ? phase(training, shiftDate(date, 7)) : ''
  const future = !!training.start && training.start > date
  return <section className="section" aria-label="Цикл нагрузки">
    <div className="section-head"><h2 className="h2">Цикл нагрузки</h2></div>
    <div className="col gap4">
      <p className="small muted">Каждая строка — одна неделя. Процент меняет число подходов в тренировке: «Разгрузка 60%» оставит около 60% подходов. После последней строки цикл начинается заново.</p>
      <label className="field"><span>Начало цикла</span>
        <input className="input" type="date" value={training.start || ''} onChange={event => { if (!event.target.value || isDate(event.target.value)) void setPref(store, 'training', {start: event.target.value || undefined}) }}/></label>
      <label className="field"><span>Недели цикла</span>
        <textarea className="textarea" value={text} maxLength={2000} rows={4} placeholder={'Объём 100%\nСила 90%\nПик 80%\nРазгрузка 60%'}
          onChange={event => setText(event.target.value)} onBlur={() => { if (text !== (training.cycle || '')) void setPref(store, 'training', {cycle: text.trim() ? text : undefined}) }}/></label>
      <div className="well small" role="status">
        {!weeks.length ? 'Цикл не задан — тренировки идут с полным числом подходов.'
          : !training.start ? 'Укажи дату начала, чтобы цикл заработал.'
          : future ? `Цикл начнётся ${fmtDate(training.start)}. До этого — полное число подходов.`
          : <>Сейчас идёт неделя: <b>{now}</b>{weeks.length > 1 && upcoming ? <>. Следующая — {upcoming}</> : null}</>}
      </div>
      {(weeks.length > 0 || training.start) && <button className="btn quiet sm" style={{alignSelf: 'flex-start'}} onClick={() => { void setPref(store, 'training', {cycle: undefined, start: undefined}); toast('Цикл выключен') }}>Выключить цикл</button>}
    </div>
  </section>
}

export default function Settings() {
  const {store} = useApp()
  const appearance = usePref('appearance')
  const training = usePref('training')
  const gyms = usePref('gyms')
  const [gymEditor, setGymEditor] = useState<{index: number | null} | null>(null)
  const [releases, setReleases] = useState(false)
  const [report, setReport] = useState(false)
  const [checking, setChecking] = useState(false)
  const rest = training.rest ?? 90
  const goal = clamp(training.goal || 3, 1, 14)
  const mode = training.mode || 'legacy'
  const list = gyms.list?.length ? gyms.list : [baseGym()]
  const currentGym = clamp(gyms.current || 0, 0, list.length - 1)
  const train = (patch: Parameters<typeof setPref<'training'>>[2]) => void setPref(store, 'training', patch)
  const chooseGym = (index: number) => { void setPref(store, 'gyms', {list, current: index}); toast(`Текущий зал — «${list[index].name}»`) }

  const checkUpdate = async () => {
    setChecking(true)
    try {
      const registration = await navigator.serviceWorker?.getRegistration()
      if (!registration) toast('Офлайн-копия приложения ещё не установлена. Обнови страницу, чтобы получить последнюю версию.')
      else {
        await registration.update()
        toast(registration.installing || registration.waiting ? 'Найдено обновление. Оно включится после перезапуска приложения.' : 'У тебя последняя версия.')
      }
    } catch { toast('Не удалось проверить обновление. Проверь интернет и попробуй ещё раз.') }
    setChecking(false)
  }

  return <div className="page">
    <button className="back" onClick={() => back('/profile')}><Icon name="back" size={20}/>Профиль</button>
    <header className="page-head"><h1 className="h1">Настройки</h1></header>

    <div className="cols">
      <div>
        <section className="section" aria-label="Оформление">
          <div className="section-head"><h2 className="h2">Оформление</h2></div>
          <Seg label="Тема" value={appearance.theme || 'auto'} onChange={theme => void setPref(store, 'appearance', {theme})}
            options={[['auto', 'Как в системе'], ['light', 'Светлая'], ['dark', 'Тёмная']]}/>
        </section>

        <section className="section" aria-label="Тренировка">
          <div className="section-head"><h2 className="h2">Тренировка</h2></div>
          <NumberField label="Отдых между подходами" unit="с" decimal={false} value={rest} onChange={value => train({rest: clamp(Math.round(value || 90), 10, 300)})}/>
          <div className="chips wrap mt2" role="group" aria-label="Быстрый выбор отдыха">
            {REST_PRESETS.map(seconds => <button key={seconds} className="chip" aria-pressed={rest === seconds} onClick={() => train({rest: seconds})}>{seconds} с</button>)}
          </div>
          <p className="caption mt2">От 10 до 300 секунд. Для отдельного упражнения отдых можно задать в программе.</p>
          <div className="list mt4">
            {/* Цель недели — отдельной строкой: чипы быстрого выбора выше относятся только к отдыху */}
            <Row title="Тренировок в неделю" sub="Цель для кольца на «Сегодня»" right={<div className="settings-stepper" role="group" aria-label="Цель тренировок за 7 дней"><button className="icon-btn solid" aria-label="Меньше" disabled={goal <= 1} onClick={() => train({goal: goal - 1})}><Icon name="minus"/></button><b className="num" aria-live="polite">{goal}</b><button className="icon-btn solid" aria-label="Больше" disabled={goal >= 14} onClick={() => train({goal: goal + 1})}><Icon name="plus"/></button></div>}/>
            <Row title="Сигнал в конце отдыха" sub="Звук и вибрация, когда пора к следующему подходу" right={<Switch label="Сигнал в конце отдыха" checked={training.signal !== false} onChange={signal => train({signal})}/>}/>
            <PushRow/>
            <Row title="Не гасить экран" sub="Во время тренировки экран остаётся включённым" right={<Switch label="Не гасить экран во время тренировки" checked={training.keepAwake !== false} onChange={keepAwake => train({keepAwake})}/>}/>
            <Row title="Подсказывать рабочий вес" sub="Ориентир по прошлой тренировке: когда прибавить, а когда остаться" right={<Switch label="Подсказывать рабочий вес" checked={training.auto !== false} onChange={auto => train({auto})}/>}/>
          </div>
        </section>

        <section className="section" aria-label="Порядок тренировок">
          <div className="section-head"><h2 className="h2">Порядок тренировок</h2></div>
          <div className="list" role="radiogroup" aria-label="Как выбирать день программы">
            {MODES.map(([key, title, text]) => <button key={key} className="item" role="radio" aria-checked={mode === key} onClick={() => train({mode: key})}>
              <span className={'mark' + (mode === key ? ' on' : '')}><Icon name="check" size={16} strokeWidth={3}/></span>
              <span className="grow"><span className="item-title" style={{display: 'block'}}>{title}</span><span className="item-sub" style={{display: 'block'}}>{text}</span></span>
            </button>)}
          </div>
        </section>
      </div>

      <div>
        <section className="section" aria-label="Залы">
          <div className="section-head"><h2 className="h2">Залы</h2><button onClick={() => setGymEditor({index: null})}>Добавить зал</button></div>
          <ul className="list">
            {list.map((gym, index) => <li key={index} className="item">
              <button className="grow settings-gym" onClick={() => setGymEditor({index})}>
                <span className="item-title wrap" style={{display: 'block'}}><span className="sr-only">Изменить зал: </span>{gym.name}</span>
                <span className="item-sub" style={{display: 'block'}}>гриф {fmt(gym.bar)} кг · блины {gym.plates.length ? gym.plates.map(plate => fmt(plate)).join(', ') : 'не выбраны'}</span></button>
              {index === currentGym ? <span className="tag good">текущий</span> : <button className="btn sm" onClick={() => chooseGym(index)}>Выбрать</button>}
            </li>)}
          </ul>
          <p className="caption mt2">Текущий зал определяет раскладку блинов, шаг гантелей и замены упражнений.</p>
        </section>

        <Cycle/>

        <section className="section" aria-label="О приложении">
          <div className="section-head"><h2 className="h2">О приложении</h2></div>
          <div className="list">
            <Row icon="info" title={`Gym ${__VERSION__}`} sub={`Сборка ${__BUILD__}`}/>
            <Row icon="note" title="Отчёт об обновлении" sub="Что изменилось в Gym 30 и чем это проверено" onClick={() => setReport(true)}/>
            <Row icon="history" title="История обновлений" onClick={() => setReleases(true)}/>
            <Row icon="refresh" title={checking ? 'Проверяем…' : 'Проверить обновление'} sub="Загрузить новую версию, если она вышла" onClick={() => { if (!checking) void checkUpdate() }} chevron={false}/>
            <a className="item" href="/models/ATTRIBUTION.md" target="_blank" rel="noopener noreferrer">
              <span className="item-icon"><Icon name="link" size={22}/></span>
              <span className="grow"><span className="item-title" style={{display: 'block'}}>3D-модель тела</span><span className="item-sub" style={{display: 'block'}}>Авторы и лицензия</span></span>
              <Icon name="next" size={20} className="chev"/></a>
          </div>
        </section>
      </div>
    </div>

    {gymEditor && <GymEditor index={gymEditor.index} onClose={() => setGymEditor(null)}/>}
    {releases && <ReleasesSheet onClose={() => setReleases(false)}/>}
    {report && <ReportSheet onClose={() => setReport(false)}/>}
  </div>
}
