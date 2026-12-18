import {exerciseMedia} from './exercise-media';
import {lookup} from './exerciseDatabase';
import {useState} from 'react';
import {Skeleton} from './design/components';

function TechniquePhoto({src, name, phase}: {src: string; name: string; phase: number}) {
  const [status,setStatus] = useState<'loading'|'ready'|'unavailable'>('loading');
  return <figure><div className="gym-technique-photo">
    {status === 'loading' && <Skeleton label="Загружаем фото техники"/>}
    {status !== 'unavailable' && <img loading="lazy" decoding="async" src={src} alt={name + ' — фаза ' + phase}
      style={{opacity:status === 'ready' ? 1 : 0}} onLoad={() => setStatus('ready')} onError={() => setStatus('unavailable')}/>}
    {status === 'unavailable' && <span>Фото недоступно</span>}
  </div><figcaption>Фаза {phase}</figcaption></figure>;
}

export default function ExerciseArt({name}: {name: string}) {
  const exercise = lookup(name);
  if (!exercise?.images.length) return <p className="muted">Фото для этого упражнения пока нет</p>;
  return <><div className="exercisePhotos">{exercise.images.map((path,index) => <TechniquePhoto key={path} src={exerciseMedia(path)} name={name} phase={index+1}/>)}</div>
    <small>Фото: Free Exercise DB · пример техники</small></>;
}
