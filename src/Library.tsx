import {useState} from 'react';
import {readDiaryRaw} from './diary-store.js';
import {matchesExercise} from './exerciseDatabase';
import ExerciseArt from './ExerciseArt';
import {extras,classify,muscleInfo} from './exerciseCatalog';
import {Button,Card,Sheet,Tabs} from './design/components';
import {Destination,EmptyState,ScreenHeading} from './design/screens';

type PlansSnapshot={plans?:{days:{ex:{name:string}[]}[]}[]};
const views=[{id:'all',label:'Все упражнения'},{id:'favorite',label:'Избранные'}];

export default function Library() {
  const [query,setQuery]=useState('');
  const [group,setGroup]=useState('Все');
  const [view,setView]=useState('all');
  const [limit,setLimit]=useState(60);
  const [selected,setSelected]=useState('');
  const [favorites,setFavorites]=useState<string[]>(()=>{
    try {
      const values=JSON.parse(localStorage.getItem('gym-library-favorites')||'[]');
      return Array.isArray(values)?values.filter(value=>typeof value==='string'):[];
    } catch {return [];}
  });
  let data:PlansSnapshot;
  try {data=JSON.parse(readDiaryRaw()||'{}');}catch{return <EmptyState title="Не удалось открыть упражнения"/>;}
  const names=[...new Set([...extras.map(item=>item[0]),...(data.plans??[]).flatMap(plan=>plan.days.flatMap(day=>day.ex.map(exercise=>exercise.name)))])];
  const groups=['Все',...new Set(names.map(classify))];
  const filtered=names.filter(name=>matchesExercise(name,query)&&(group==='Все'||classify(name)===group)&&(view==='all'||favorites.includes(name)));
  function toggle(name:string){
    const next=favorites.includes(name)?favorites.filter(item=>item!==name):[...favorites,name];
    localStorage.setItem('gym-library-favorites',JSON.stringify(next));setFavorites(next);
  }
  return <section>
    <ScreenHeading title="Упражнения"/>
    <div className="gym-library-controls">
      <Tabs items={views} value={view} onChange={value=>{setView(value);setLimit(60);}} label="Коллекция упражнений"/>
      <label>Поиск упражнения<input type="search" placeholder="Название упражнения" value={query} onChange={event=>{setQuery(event.target.value);setLimit(60);}}/></label>
      <label>Группа мышц<select value={group} onChange={event=>{setGroup(event.target.value);setLimit(60);}}>
        {groups.map(item=><option key={item} value={item}>{item==='Все'?'Все группы':item}</option>)}
      </select></label>
    </div>
    <small role="status">Найдено: {filtered.length}</small>
    {filtered.length?<div className="gym-library-list">{filtered.slice(0,limit).map(name=><Destination key={name} icon="lift" title={name}
      detail={classify(name)+(favorites.includes(name)?' · Избранное':'')} onClick={()=>setSelected(name)}/>)}</div>
      :<EmptyState title={view==='favorite'&&!favorites.length?'Избранных упражнений пока нет':'Упражнения не найдены'}>
        <Button tone="quiet" onClick={()=>{setView('all');setGroup('Все');setQuery('');}}>Показать все упражнения</Button>
      </EmptyState>}
    {filtered.length>limit&&<Button onClick={()=>setLimit(value=>value+60)}>Показать ещё</Button>}
    {selected&&<Sheet title={selected} onClose={()=>setSelected('')}>
      <ExerciseArt name={selected}/>
      <Card className="gym-muscle-details"><h3>Мышцы</h3><p>{muscleInfo(selected).primary}</p>
        {muscleInfo(selected).secondary.length>0&&<small>Дополнительно · {muscleInfo(selected).secondary.join(', ')}</small>}
      </Card>
      <Button icon="check" aria-pressed={favorites.includes(selected)} onClick={()=>toggle(selected)}>{favorites.includes(selected)?'Убрать из избранного':'В избранное'}</Button>
      <a className="gym-external-link" href={'https://www.youtube.com/results?search_query='+encodeURIComponent(selected+' техника выполнения')} target="_blank" rel="noopener noreferrer">Найти видео техники</a>
    </Sheet>}
  </section>;
}
