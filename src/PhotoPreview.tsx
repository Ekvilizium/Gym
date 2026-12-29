import {useEffect,useRef,useState} from 'react';
import {defaultPlan} from './bootstrap';
import {canDisplayPhoto,parseBackup} from './diary-format.js';
import {GymMedia,type Photo} from './diary-media.js';
import {Button,Card} from './design/components';
import {ScreenHeading} from './design/screens';

export default function PhotoPreview() {
  const [images,setImages] = useState<Photo[]>([]);
  const [urls,setUrls] = useState<Record<string,string>>({});
  const [first,setFirst] = useState('');
  const [last,setLast] = useState('');
  const [split,setSplit] = useState(50);
  const [message,setMessage] = useState('');
  const request = useRef(0);
  useEffect(()=>{
    const links = Object.fromEntries(images.map(photo=>[photo.id,URL.createObjectURL(photo.data)]));
    setUrls(links);
    return ()=>Object.values(links).forEach(URL.revokeObjectURL);
  },[images]);
  async function open(files: File[]) {
    const revision = ++request.current;
    setMessage('');
    try {
      const loaded = (await Promise.all(files.map(async file=>{
        if (canDisplayPhoto(file.type)) return [{id:crypto.randomUUID(),date:new Date(file.lastModified).toLocaleDateString('sv-SE'),data:file}];
        const archive = parseBackup(await file.text(),defaultPlan);
        return archive.photos.map(GymMedia.decodePhoto).filter(photo=>canDisplayPhoto(photo.data.type));
      }))).flat();
      if (revision !== request.current) return;
      if (!loaded.length) {setMessage('В выбранных файлах нет фотографий.');return;}
      const sorted = [...new Map(loaded.map(item=>[item.id,item])).values()].sort((a,b)=>a.date.localeCompare(b.date));
      setImages(sorted);setFirst(sorted[0].id);setLast(sorted.at(-1)!.id);setSplit(50);
    } catch {if (revision === request.current) setMessage('Не удалось открыть фото. Выбери изображение или резервную копию Gym.');}
  }
  return <section className="gym-photo-preview">
    <ScreenHeading title="Фото прогресса"/>
    <Card>
      <p>Выбери фото с устройства или файл резервной копии Gym. Снимки открываются только для просмотра.</p>
      <label>Открыть файлы<input type="file" accept="image/*,.json,application/json" multiple onChange={event=>{
        const files=Array.from(event.target.files??[]);event.target.value='';if(files.length) void open(files);
      }}/></label>
      {message && <p role="status">{message}</p>}
    </Card>
    {images.length>0 && <Card>
      <div className="gym-section-title"><h2>{images.length>1?'До и после':'Просмотр'}</h2><Button tone="quiet" onClick={()=>{request.current++;setImages([]);}}>Закрыть фото</Button></div>
      {images.length>1 && <div className="gym-form-grid">
        <label>Фото до<select value={first} onChange={event=>setFirst(event.target.value)}>{images.map((item,index)=><option key={item.id} value={item.id}>{item.date} · {index+1}</option>)}</select></label>
        <label>Фото после<select value={last} onChange={event=>setLast(event.target.value)}>{images.map((item,index)=><option key={item.id} value={item.id}>{item.date} · {index+1}</option>)}</select></label>
      </div>}
      {urls[last] && <div className="gym-photo-compare">
        <img src={urls[last]} alt={images.length>1?'Фото после':'Фото прогресса'}/>
        {images.length>1 && urls[first] && <img src={urls[first]} alt="Фото до" style={{clipPath:'inset(0 '+(100-split)+'% 0 0)'}}/>}
      </div>}
      {images.length>1 && <label>Граница сравнения<input type="range" min="0" max="100" value={split} onChange={event=>setSplit(Number(event.target.value))}/></label>}
    </Card>}
  </section>;
}
