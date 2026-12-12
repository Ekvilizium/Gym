import { useEffect, useState } from 'react';
import { defaultPlan } from './bootstrap';
import { ask } from './diary-dialog.js';
import { canDisplayPhoto, parseBackup } from './diary-format.js';
import { GymMedia } from './diary-media.js';
import { downloadDiary } from './Backup';
import { subscribeDiary } from './DiaryNotice';
import { listPhotos, migrateInlinePhotos, putPhoto, deletePhoto, type Photo } from './storage';

export default function Body() {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [urls, setUrls] = useState<Record<string,string>>({});
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [split, setSplit] = useState(50);
  const [error, setError] = useState('');
  async function refresh() {
    try {
      setPhotos((await listPhotos()).sort((left,right) => left.date.localeCompare(right.date)));
    } catch {
      setError('Хранилище фотографий недоступно.');
    }
  }
  useEffect(() => {
    void refresh();
    return subscribeDiary(() => void refresh());
  }, []);
  useEffect(() => {
    const links = Object.fromEntries(photos.map(photo => [photo.id, URL.createObjectURL(photo.data)]));
    setUrls(links);
    return () => Object.values(links).forEach(URL.revokeObjectURL);
  }, [photos]);

  async function add(file: File) {
    try {
      if (!canDisplayPhoto(file.type)) throw new Error('Выбери фотографию поддерживаемого формата.');
      await putPhoto({id: crypto.randomUUID(), date: new Date().toLocaleDateString('sv-SE'), data: file});
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось сохранить фото.');
    }
  }
  async function backup() {
    try {
      const data = await Promise.all((await listPhotos()).map(GymMedia.encodePhoto));
      downloadDiary(JSON.stringify({format: 'gym-photos-v1', photos: data}), 'gym-photos.json');
    } catch {
      setError('Не удалось создать копию фото.');
    }
  }
  async function restore(file: File) {
    try {
      const {state, photos: incoming} = parseBackup(await file.text(), defaultPlan);
      if (state) throw new Error('Открой резервную копию фото или восстанови дневник из настроек.');
      await GymMedia.addPhotos(incoming.map(GymMedia.decodePhoto));
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось восстановить копию фото.');
    }
  }
  async function migrate() {
    try {
      await migrateInlinePhotos();
      await refresh();
    } catch {
      setError('Импорт старых фото прерван. Оригиналы сохранены.');
    }
  }
  async function remove(id: string) {
    if (!await ask('Удалить фотографию?', 'Удалить')) return;
    try {
      await deletePhoto(id);
      await refresh();
    } catch {
      setError('Не удалось удалить фото.');
    }
  }

  const rasterPhotos = photos.filter(photo => canDisplayPhoto(photo.data.type));
  const first = (rasterPhotos.some(photo => photo.id === a) ? a : rasterPhotos[0]?.id) || '';
  const last = (rasterPhotos.some(photo => photo.id === b) ? b : rasterPhotos.at(-1)?.id) || '';
  return <section>
    <h1>Фото прогресса</h1>
    <p className="muted">Фотографии хранятся на этом устройстве. Для них доступна отдельная резервная копия.</p>
    {error && <p role="alert">{error}</p>}
    <input type="file" accept="image/*" onChange={event => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (file) void add(file);
    }}/>
    <button onClick={() => void backup()}>Скачать резервную копию фото</button>
    <label>Восстановить копию фото
      <input type="file" accept=".json,application/json" onChange={event => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (file) void restore(file);
      }}/>
    </label>
    <button onClick={() => void migrate()}>Импортировать старые фото</button>
    {rasterPhotos.length > 1 && <div className="card">
      <h2>До / после</h2>
      <select aria-label="Фото до" value={first} onChange={event => setA(event.target.value)}>
        {rasterPhotos.map((photo,i) => <option key={photo.id} value={photo.id}>{photo.date} · {i+1}</option>)}
      </select>
      <select aria-label="Фото после" value={last} onChange={event => setB(event.target.value)}>
        {rasterPhotos.map((photo,i) => <option key={photo.id} value={photo.id}>{photo.date} · {i+1}</option>)}
      </select>
      <div style={{position:'relative',aspectRatio:'3/4',overflow:'hidden'}}>
        <img src={urls[last]} alt="Фото после" style={{width:'100%',height:'100%',objectFit:'contain'}}/>
        <img src={urls[first]} alt="Фото до" style={{position:'absolute',inset:0,width:'100%',height:'100%',objectFit:'contain',clipPath:'inset(0 '+(100-split)+'% 0 0)'}}/>
      </div>
      <input aria-label="Граница сравнения" type="range" min="0" max="100" value={split} onChange={event => setSplit(Number(event.target.value))}/>
    </div>}
    <div className="grid">{photos.map(photo => <div className="card photoTile" key={photo.id}>
      {canDisplayPhoto(photo.data.type) && <img src={urls[photo.id]} alt="Фото прогресса"/>}
      <small>{photo.date}</small>
      <a href={urls[photo.id]} download={photo.date+'-'+photo.id}>Сохранить фото</a>
      <button className="danger" onClick={() => void remove(photo.id)}>Удалить</button>
    </div>)}</div>
  </section>;
}
