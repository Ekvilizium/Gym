import {readDiaryRaw,writeDiary} from './diary-store.js';
import {useState} from 'react';
import {Button,Card,Chart,Sheet} from './design/components';
import {EmptyState,PageAction,ScreenHeading,formatNumber,shortDate} from './design/screens';

const fields=[['weight','Вес, кг'],['chest','Грудь, см'],['waist','Талия, см'],['hips','Бёдра, см'],['arm','Бицепс, см'],['thigh','Бедро, см'],['calf','Икра, см']];
type Measure={date:string;[key:string]:string|number};
type Data={version:number;measurements?:Measure[];body?:Measure[]};
const today=()=>new Date().toLocaleDateString('sv-SE');

export default function Measures() {
  const [,refresh]=useState(0);
  const [field,setField]=useState('weight');
  const [adding,setAdding]=useState(false);
  const [error,setError]=useState('');
  let state:Data;
  try {state=JSON.parse(readDiaryRaw()||'null');if(!state)throw Error();}
  catch {return <EmptyState title="Не удалось прочитать замеры"/>;}
  const points=(state.measurements??[]).slice().sort((a,b)=>a.date.localeCompare(b.date))
    .filter(item=>typeof item[field]==='number').map(item=>({date:item.date,value:Number(item[field])}));
  const last=points.at(-1);
  const label=fields.find(([value])=>value===field)?.[1]??'Замеры';
  return <section>
    <ScreenHeading title="Замеры тела"/>
    <Card>
      <h2>Динамика</h2>
      <label>Показатель<select value={field} onChange={event=>setField(event.target.value)}>
        {fields.map(([value,text])=><option key={value} value={value}>{text}</option>)}
      </select></label>
      {last && <div className="gym-chart-number"><strong>{formatNumber(last.value)}</strong>
        {points.length>1 && <span>Изменение · {(last.value-points[0].value).toFixed(1)}</span>}</div>}
      {last?<Chart key={field} values={points.map(point=>point.value)} label={'Динамика: '+label}/>:<p className="gym-muted">Добавь первый замер.</p>}
    </Card>
    {last&&<Card><h2>История</h2>{points.slice().reverse().map(item=><div key={item.date} className="gym-history-row"><span>{shortDate(item.date)}</span><b>{formatNumber(item.value)}</b></div>)}</Card>}
    <PageAction><Button tone="primary" icon="plus" className="gym-full-button" onClick={()=>setAdding(true)}>Добавить замер</Button></PageAction>
    {adding&&<Sheet title="Добавить замер" onClose={()=>{setAdding(false);setError('');}}>
      <form onSubmit={event=>{
        event.preventDefault();
        const data=new FormData(event.currentTarget),date=String(data.get('date'));
        try {
          const raw=readDiaryRaw();
          const next=JSON.parse(raw||'null') as Data|null;
          if(next?.version!==3)throw Error();
          const item:Measure={...(next.measurements??[]).find(value=>value.date===date),date};
          for(const [key]of fields){
            const value=String(data.get(key)||'');
            if(value&&Number(value)>0)item[key]=Number(value);
          }
          next.measurements=[...(next.measurements??[]).filter(value=>value.date!==date),item];
          if(typeof item.weight==='number')next.body=[...(next.body??[]).filter(value=>value.date!==date),{date,w:item.weight}];
          writeDiary(next,raw);refresh(value=>value+1);setError('');setAdding(false);
        } catch {setError('Не удалось сохранить замеры.');}
      }}>
        <label>Дата<input name="date" type="date" required defaultValue={today()}/></label>
        <div className="gym-form-grid">{fields.map(([name,title])=><label key={name}>{title}<input name={name} type="number" min="1" max="500" step="0.1"/></label>)}</div>
        {error&&<p role="alert">{error}</p>}<Button tone="primary" type="submit">Сохранить замеры</Button>
      </form>
    </Sheet>}
  </section>;
}
