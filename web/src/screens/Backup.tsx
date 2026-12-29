import {useMemo, useRef, useState} from 'react'
import {useApp, useList, useSync, useWorkouts} from '../data/hooks'
import {addPhoto, blobToDataUrl, dataUrlToBlob, photoFile, saveMedia} from '../data/photos'
import {buildBackup, planImport, preview, readBackup, type ImportMode, type Item, type MediaFile, type Parsed} from '../domain/backup'
import {bodyCsv, workoutsCsv} from '../domain/csv'
import {finishedOnly} from '../domain/metrics'
import {today} from '../domain/types'
import {Icon} from '../ui/icons'
import {count, Disclosure, fmt, Row, Seg, Sheet, Stat, toast} from '../ui/kit'
import {back} from '../ui/router'
import {download, useOnline} from './download'

const CSV = 'text/csv;charset=utf-8'
const MAX_FILE = 400 * 1024 * 1024
const PHOTO_META = 'importedPhotos'
const size = (bytes: number) => (bytes >= 1048576 ? fmt(Math.round(bytes / 104857.6) / 10) + ' МБ' : fmt(Math.max(1, Math.round(bytes / 1024))) + ' КБ')

type Incoming = {name: string; parsed: Parsed}
const noop = () => {}
type Result = {added: number; filled: number; overwritten: number; kept: number; photos: number; photosFailed: number; before?: string}

function ImportSheet({incoming, onDone, onClose}: {incoming: Incoming; onDone: (result: Result) => void; onClose: () => void}) {
  const {store, user} = useApp()
  const {parsed} = incoming
  const [mode, setMode] = useState<ImportMode>('add')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const lookup = (kind: Item['kind'], id: string) => store.get(kind, id)
  const summary = useMemo(() => preview(parsed.records, lookup), [parsed, store])
  const plan = useMemo(() => planImport(parsed.records, lookup, mode), [parsed, store, mode])
  const seenPhotos = useMemo(() => new Set(store.getMeta<string[]>(PHOTO_META) || []), [store])
  const photoKey = (photo: Parsed['legacyPhotos'][number]) => `${photo.id}|${photo.date}|${photo.data.length}`
  const newPhotos = parsed.legacyPhotos.filter(photo => !seenPhotos.has(photoKey(photo)))
  const nothing = !plan.write.length && !newPhotos.length && !parsed.media.length

  const apply = async () => {
    setBusy('Импортируем…'); setError('')
    try {
      const result: Result = {added: plan.added, filled: plan.filled, overwritten: plan.overwritten, kept: plan.kept, photos: 0, photosFailed: 0}
      // Прежние версии перезаписываемых записей — в файл, до любых изменений.
      if (plan.replaced.length) {
        result.before = JSON.stringify(buildBackup(plan.replaced, {version: __VERSION__, account: user.email}))
        download(`gym-before-import-${today()}.json`, result.before)
      }
      // Файлы фото формата 4: только те, на которые ссылается запись, и которых нет на устройстве.
      if (parsed.media.length) {
        const referenced = new Set([...parsed.records, ...store.list('photo').map(({id, data}) => ({kind: 'photo' as const, id, data}))]
          .flatMap(record => (record.kind === 'photo' ? [(record.data as {mediaId: string}).mediaId] : [])))
        const local = new Set(await store.blobKeys())
        for (const file of parsed.media) if (referenced.has(file.mediaId) && !local.has(file.mediaId)) await saveMedia(store, file.mediaId, dataUrlToBlob(file.data))
      }
      await store.putMany(plan.write)
      if (store.writeError) throw new Error('Не удалось записать на устройство: похоже, закончилось место. Импорт не завершён — освободи место и повтори, уже добавленное не задвоится.')
      // Фото из старых копий становятся записями галереи.
      for (const [i, photo] of newPhotos.entries()) {
        setBusy(`Переносим фото: ${i + 1} из ${newPhotos.length}…`)
        try { await addPhoto(store, dataUrlToBlob(photo.data), photo.date); seenPhotos.add(photoKey(photo)); result.photos++ }
        catch { result.photosFailed++ }
      }
      if (result.photos) await store.setMeta(PHOTO_META, [...seenPhotos])
      onDone(result)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Импорт не удался. Дневник не изменён.')
      setBusy('')
    }
  }

  return <Sheet title="Восстановление из файла" onClose={busy ? noop : onClose} full
    footer={<button className="btn primary lg wide" disabled={!!busy || nothing} onClick={() => void apply()}>
      {busy || (nothing ? 'Всё уже есть в дневнике' : mode === 'replace' ? 'Импортировать с заменой' : 'Добавить недостающее')}</button>}>
    <p className="small muted wrap">Файл «{incoming.name}» · формат: <b>{parsed.format}</b></p>
    <div className="stats mt4">
      <Stat value={fmt(summary.fresh)} label="новых"/>
      <Stat value={fmt(summary.same)} label="уже есть"/>
      <Stat value={fmt(summary.different)} label="отличаются"/>
    </div>
    {summary.kinds.length > 0 && <ul className="list mt4" style={{background: 'var(--well)'}}>
      {summary.kinds.map(row => <li key={row.kind}><Row title={row.label}
        sub={[row.fresh && `новых ${row.fresh}`, row.same && `уже есть ${row.same}`, row.different && `отличаются ${row.different}`].filter(Boolean).join(' · ')}
        right={<b className="num" style={{fontSize: 22}}>{fmt(row.total)}</b>}/></li>)}
    </ul>}
    {(parsed.legacyPhotos.length > 0 || parsed.media.length > 0) && <p className="small mt4">
      {parsed.legacyPhotos.length > 0 && <>Фото из прежней версии: {parsed.legacyPhotos.length}{newPhotos.length < parsed.legacyPhotos.length ? `, из них уже перенесено ${parsed.legacyPhotos.length - newPhotos.length}` : ''}. Они добавятся в галерею. </>}
      {parsed.media.length > 0 && <>Файлов фото в копии: {parsed.media.length}.</>}</p>}
    {!summary.total && !parsed.legacyPhotos.length && <p className="banner mt4"><Icon name="info" size={20}/><span>В файле нет записей.</span></p>}

    <div className="mt6"><div className="label" style={{marginBottom: 6}}>Что делать с совпадающими записями</div>
      <Seg label="Режим импорта" value={mode} onChange={setMode} options={[['add', 'Добавить недостающее'], ['replace', 'Заменить совпадающие']]}/>
      <p className="small muted mt2">{mode === 'add'
        ? 'Добавятся только записи, которых нет в дневнике. В настройках, замерах и днях питания дополнятся пустые поля; всё, что уже записано, останется как есть.'
        : 'Отличающиеся записи возьмутся из файла. Их текущие версии сначала сохранятся в файл «копия до импорта» — он скачается автоматически.'}</p>
      <p className="small mt2" role="status">Будет добавлено: <b>{plan.added}</b>{plan.filled ? <>, дополнено: <b>{plan.filled}</b></> : null}
        {plan.overwritten ? <>, заменено: <b>{plan.overwritten}</b></> : null}, без изменений: <b>{plan.kept}</b>.</p>
    </div>
    {error && <p className="banner bad mt4" role="alert">{error}</p>}
  </Sheet>
}

export default function Backup() {
  const {store, sync, user, verified} = useApp()
  const status = useSync()
  const online = useOnline()
  const workouts = useWorkouts()
  const body = useList('body')
  const photos = useList('photo')
  const plans = useList('plan')
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState('')
  const [incoming, setIncoming] = useState<Incoming | null>(null)
  const [error, setError] = useState('')
  const [result, setResult] = useState<Result | null>(null)
  const [resyncing, setResyncing] = useState(false)
  const finished = useMemo(() => finishedOnly(workouts), [workouts])
  const records = (): Item[] => store.all().filter(record => record.data).map(({kind, id, data}) => ({kind, id, data}))

  const exportJson = async (withPhotos: boolean) => {
    try {
      let media: MediaFile[] | undefined, missing = 0
      if (withPhotos) {
        media = []
        const ids = [...new Set(store.list('photo').map(photo => photo.data.mediaId))]
        for (const [i, mediaId] of ids.entries()) {
          setBusy(`Собираем фото: ${i + 1} из ${ids.length}…`)
          const blob = await photoFile(store, mediaId)
          if (blob) media.push({mediaId, data: await blobToDataUrl(blob)})
          else missing++
        }
      }
      setBusy('Готовим файл…')
      const file = new Blob([JSON.stringify(buildBackup(records(), {version: __VERSION__, account: user.email}, media))], {type: 'application/json'})
      download(`gym-backup-${today()}${withPhotos ? '-photos' : ''}.json`, file)
      toast(missing ? `Копия скачана (${size(file.size)}), но ${count(missing, 'фото', 'фото', 'фото')} не удалось получить — подключись к сети и повтори.` : `Копия скачана · ${size(file.size)}`)
    } catch { toast('Не удалось собрать копию. Попробуй вариант без фотографий.') }
    setBusy('')
  }

  const read = async (file: File | undefined) => {
    if (!file) return
    setError(''); setResult(null)
    try {
      if (file.size > MAX_FILE) throw new Error('Файл слишком большой. Попробуй копию без фотографий.')
      setIncoming({name: file.name, parsed: readBackup(await file.text())})
    } catch (reason) {
      setError(reason instanceof Error && reason.message ? reason.message : 'Не удалось прочитать файл.')
    }
  }
  const resync = async () => {
    setResyncing(true)
    await sync.resync().catch(() => {})
    setResyncing(false)
    const state = sync.getStatus().state
    toast(state === 'synced' || state === 'pending' || state === 'syncing' ? 'Сверка завершена: дневник на устройстве и сервере совпадает.' : 'Сверка не удалась — нет связи с сервером. Попробуй позже.')
  }

  return <div className="page">
    <button className="back" onClick={() => back('/profile')}><Icon name="back" size={20}/>Профиль</button>
    <header className="page-head"><h1 className="h1">Резервная копия</h1></header>

    {status.state === 'storage' && <div className="banner bad" role="alert" style={{marginBottom: 'var(--s5)'}}>
      <Icon name="warn" size={20}/>
      <span className="grow"><b>Дневник не сохраняется на устройство.</b> Похоже, закончилось место. Скачай копию прямо сейчас, пока приложение открыто, — иначе последние записи могут пропасть.</span>
      <button className="btn sm ink" disabled={!!busy} onClick={() => void exportJson(false)}>Скачать копию</button>
    </div>}

    <div className="cols">
      <div>
        <section className="section" aria-label="Скачать копию">
          <div className="section-head"><h2 className="h2">Скачать</h2></div>
          <div className="stats four">
            <Stat value={fmt(finished.length)} label="тренировок"/>
            <Stat value={fmt(plans.filter(plan => !plan.data.versionOf).length)} label="программ"/>
            <Stat value={fmt(body.length)} label="замеров"/>
            <Stat value={fmt(photos.length)} label="фото"/>
          </div>
          <div className="col mt4">
            <button className="btn primary lg wide" disabled={!!busy} onClick={() => void exportJson(false)}><Icon name="download" size={22}/>{busy || 'Скачать полную копию'}</button>
            {photos.length > 0 && <button className="btn wide" disabled={!!busy} onClick={() => void exportJson(true)}><Icon name="camera" size={20}/>Скачать с фотографиями</button>}
          </div>
          <p className="caption mt2">В файле — всё: тренировки, программы, свои упражнения, замеры, питание, залы и настройки.
            {photos.length > 0 && ` Вариант с фотографиями может быть большим — примерно ${size(photos.length * 450_000)}; собирается дольше.`}</p>
        </section>

        <section className="section" aria-label="Экспорт в CSV">
          <div className="section-head"><h2 className="h2">Экспорт в CSV</h2></div>
          <div className="list">
            <Row icon="barbell" title="Тренировки" sub="Строка на каждый выполненный подход" chevron={false}
              onClick={finished.length ? () => { download(`gym-workouts-${today()}.csv`, workoutsCsv(workouts), CSV); toast('Файл с тренировками скачан') } : undefined}
              right={finished.length ? <Icon name="download" size={20} className="chev"/> : <span className="caption">нет данных</span>}/>
            <Row icon="ruler" title="Замеры тела" sub="Вес и обхваты по датам" chevron={false}
              onClick={body.length ? () => { download(`gym-body-${today()}.csv`, bodyCsv(body.map(({id, data}) => ({...data, date: id}))), CSV); toast('Файл с замерами скачан') } : undefined}
              right={body.length ? <Icon name="download" size={20} className="chev"/> : <span className="caption">нет данных</span>}/>
          </div>
          <p className="caption mt2">Открывается в Excel, Numbers и Google Таблицах. Восстановить дневник из CSV нельзя — для этого нужна полная копия.</p>
        </section>
      </div>

      <div>
        <section className="section" aria-label="Восстановить из файла">
          <div className="section-head"><h2 className="h2">Восстановить</h2></div>
          <input ref={input} type="file" accept=".json,application/json" hidden onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; void read(file) }}/>
          <button className="btn wide" onClick={() => input.current?.click()}><Icon name="upload" size={20}/>Восстановить из файла</button>
          <p className="caption mt2">Подходят копии Gym Next и всех прежних версий Gym. Сначала покажем, что в файле, — дневник изменится только после подтверждения.</p>
          {error && <p className="banner bad mt4" role="alert"><Icon name="warn" size={20}/><span>{error}</span></p>}
          {result && <div className="banner info mt4" role="status"><Icon name="check" size={20}/>
            <span className="grow">Импорт завершён. Добавлено: {result.added}{result.filled ? `, дополнено: ${result.filled}` : ''}{result.overwritten ? `, заменено: ${result.overwritten}` : ''}, без изменений: {result.kept}
              {result.photos ? `. Фото перенесено: ${result.photos}` : ''}{result.photosFailed ? `. Не удалось перенести фото: ${result.photosFailed}` : ''}.
              {result.before && <button className="btn sm mt2" style={{display: 'flex'}} onClick={() => download(`gym-before-import-${today()}.json`, result.before!)}><Icon name="download" size={18}/>Скачать копию до импорта ещё раз</button>}</span></div>}

          <div className="panel tight mt4">
            <Disclosure title="Как перенести дневник со старого адреса" sub="Три шага, данные не потеряются">
              <ol className="col gap2 small" style={{listStyle: 'decimal', paddingLeft: 20}}>
                <li>Открой прежний Gym и скачай файл: «Профиль» → «Резервная копия» → «Скачать полную копию».</li>
                <li>Здесь нажми «Восстановить из файла» и выбери этот файл.</li>
                <li>Проверь предпросмотр и подтверди. Тренировки, программы, замеры, питание, залы и настройки появятся сразу, активная программа останется активной.</li>
              </ol>
              <p className="caption mt2">Повторный импорт того же файла ничего не задвоит. Со старого адреса данные сами не переезжают — браузер хранит их отдельно для каждого адреса.</p>
            </Disclosure>
          </div>
        </section>

        <section className="section" aria-label="Сверка с сервером">
          <div className="section-head"><h2 className="h2">Сверка с сервером</h2></div>
          <p className="small muted">Обычно не нужна: синхронизация работает сама. Запусти, если на разных устройствах видишь разные данные или сервер восстанавливали из резервной копии. Приложение перечитает весь дневник и отправит то, чего на сервере нет.</p>
          <button className="btn wide mt4" disabled={resyncing || !online || !verified} onClick={() => void resync()}><Icon name="refresh" size={20}/>{resyncing ? 'Сверяем…' : 'Полная сверка с сервером'}</button>
          {(!online || !verified) && <p className="caption mt2">{online ? 'Сначала войди в аккаунт заново.' : 'Нужен интернет.'}</p>}
        </section>
      </div>
    </div>

    {incoming && <ImportSheet incoming={incoming} onClose={() => setIncoming(null)}
      onDone={done => { setIncoming(null); setResult(done); toast('Импорт завершён') }}/>}
  </div>
}
