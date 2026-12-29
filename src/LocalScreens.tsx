import {useState} from 'react';
import {ask} from './diary-dialog.js';
import {readDiaryRaw,writeDiary} from './diary-store.js';
import {Button,Card,Sheet} from './design/components';
import {EmptyState,PageAction,ScreenHeading,formatNumber} from './design/screens';

type Food={meal?:string;id:string;date:string;name:string;k:number;p:number;f:number;c:number};
type Data={version:number;food?:Food[];profile?:{name?:string;goal?:string};water?:Record<string,number>;[key:string]:unknown};
const today=()=>new Date().toLocaleDateString('sv-SE');
const fields=[['k','Калории, ккал'],['p','Белки, г'],['f','Жиры, г'],['c','Углеводы, г']] as const;

export default function LocalScreens({screen}: {screen:'profile'|'nutrition'}) {
  const [date,setDate]=useState(today);
  const [error,setError]=useState('');
  const [adding,setAdding]=useState(false);
  const [saved,setSaved]=useState(false);
  const [revision,refresh]=useState(0);
  let state:Data;
  try {
    state=JSON.parse(readDiaryRaw()||'null');
    if(state?.version!==3) throw Error();
  } catch {return <EmptyState title="Дневник временно недоступен"/>;}
  function commit(change:(next:Data)=>void) {
    try {
      const raw=readDiaryRaw();
      const next=JSON.parse(raw||'null') as Data|null;
      if(next?.version!==3) throw Error();
      change(next);writeDiary(next,raw);refresh(value=>value+1);setError('');return true;
    } catch {setError('Не удалось сохранить изменения.');return false;}
  }
  if(screen==='profile') return <Card>
    <h2>Личные данные</h2>
    <form key={revision} onSubmit={event=>{
      event.preventDefault();
      const data=new FormData(event.currentTarget);
      setSaved(commit(next=>{next.profile={...next.profile,name:String(data.get('name')),goal:String(data.get('goal'))};}));
    }}>
      <label>Имя<input name="name" defaultValue={state.profile?.name}/></label>
      <label>Цель<input name="goal" defaultValue={state.profile?.goal}/></label>
      <Button tone="primary" type="submit">Сохранить профиль</Button>
    </form>
    {saved && <p role="status">Профиль сохранён.</p>}{error && <p role="alert">{error}</p>}
  </Card>;
  const items=(state.food??[]).filter(item=>item.date===date);
  return <section className="gym-nutrition">
    <ScreenHeading title="Питание"/>
    <Card>
      <label>День<input type="date" value={date} onChange={event=>setDate(event.target.value)}/></label>
      <div className="gym-chart-number"><strong>{formatNumber(items.reduce((sum,item)=>sum+item.k,0))} <small>ккал</small></strong></div>
      <div className="gym-stat-grid gym-stat-grid--three">
        {fields.slice(1).map(([key,label])=><div className="gym-card" key={key}><small>{label}</small><b>{Math.round(items.reduce((sum,item)=>sum+Number(item[key]||0),0))}</b></div>)}
      </div>
    </Card>
    {error && !adding && <p role="alert">{error}</p>}
    {items.length ? <section><h2>Приёмы пищи</h2>{items.map(item=><Card key={item.id}>
      <div className="gym-section-title"><div><small>{item.meal||'Без категории'}</small><h3>{item.name}</h3></div><strong>{formatNumber(item.k)} ккал</strong></div>
      <div className="row"><Button onClick={()=>commit(next=>{(next.food??=[]).push({...item,id:crypto.randomUUID(),date});})}>Повторить</Button>
        <Button className="gym-destructive" tone="quiet" onClick={async()=>{if(await ask('Удалить запись о продукте?','Удалить'))commit(next=>{next.food=(next.food??[]).filter(value=>value.id!==item.id);});}}>Удалить</Button></div>
    </Card>)}</section> : <EmptyState title="На этот день нет записей"/>}
    <Card className="gym-section-title"><div><h2>Вода</h2><small>{state.water?.[date]||0} мл</small></div>
      <Button onClick={()=>commit(next=>{next.water??={};next.water[date]=(next.water[date]||0)+250;})}>+250 мл</Button>
    </Card>
    <PageAction><Button tone="primary" icon="plus" className="gym-full-button" onClick={()=>setAdding(true)}>Добавить продукт</Button></PageAction>
    {adding && <Sheet title="Добавить продукт" onClose={()=>setAdding(false)}>
      <form onSubmit={event=>{
        event.preventDefault();const data=new FormData(event.currentTarget);
        if(commit(next=>{(next.food??=[]).push({id:crypto.randomUUID(),date,meal:String(data.get('meal')),name:String(data.get('name')),
          k:Number(data.get('k')),p:Number(data.get('p')),f:Number(data.get('f')),c:Number(data.get('c'))});}))setAdding(false);
      }}>
        <label>Продукт<input name="name" list="food-library" required/></label>
        <datalist id="food-library">{[...new Set((state.food??[]).map(item=>item.name))].map(name=><option key={name} value={name}/>)}</datalist>
        <label>Приём пищи<select name="meal">{['Завтрак','Обед','Ужин','Перекус'].map(meal=><option key={meal}>{meal}</option>)}</select></label>
        <div className="gym-form-grid">{fields.map(([key,label])=><label key={key}>{label}<input name={key} type="number" min="0" max="10000" step="any" required/></label>)}</div>
        {error && <p role="alert">{error}</p>}
        <Button tone="primary" type="submit">Добавить</Button>
      </form>
    </Sheet>}
  </section>;
}
