import {today} from './workout-context'
import {identity} from './training'
import {useState} from 'react';
import {createPortal} from 'react-dom';
import {progression} from './progression';
import {loadState} from './storage';
import {Card,Chart,Sheet,Tabs} from './design/components';
import {formatNumber,shortDate} from './design/screens';

const periods=[{id:'7',label:'7 дн.'},{id:'30',label:'30 дн.'},{id:'90',label:'90 дн.'},{id:'0',label:'Всё'}];
const metrics=[{id:'weight',label:'Вес'},{id:'reps',label:'Повторы'},{id:'volume',label:'Тоннаж'}];
type Metric='weight'|'reps'|'volume';

export default function ExerciseHistory({name,close}:{name:string;close:()=>void}) {
  const [period,setPeriod]=useState(90);
  const [metric,setMetric]=useState<Metric>('weight');
  const state=loadState();
  const trend=progression(Object.values(state?.sessions??{}).filter(s=>s.date<=today()).map(s=>({...s,ex:s.ex.map(x=>({...x,name:identity(x.name)}))})),identity(name));
  const cutoff=new Date();
  cutoff.setDate(cutoff.getDate()-period+1);
  const minDate=cutoff.toLocaleDateString('sv-SE');
  const entries=Object.entries(state?.sessions??{}).filter(([,item])=>item.finished&&item.date<=today()&&(!period||item.date>=minDate)).flatMap(([id,item])=>{
    const rows=item.ex.filter(exercise=>identity(exercise.name)===identity(name)).flatMap(exercise=>exercise.rows)
      .filter(row=>row.done&&Number(row.r)>0&&Number.isFinite(Number(row.w))&&Number(row.w)>=0);
    if(!rows.length)return [];
    const work=rows.filter(row=>!row.kind||row.kind==='work');
    return [{id,date:item.date,rows,weight:work.length?Math.max(...work.map(row=>Number(row.w))):null,
      reps:work.length?Math.max(...work.map(row=>Number(row.r))):null,volume:rows.reduce((sum,row)=>sum+Number(row.w)*Number(row.r),0)}];
  }).sort((a,b)=>a.date.localeCompare(b.date));
  const points=entries.filter(item=>item[metric]!==null);
  const values=points.map(item=>Number(item[metric]));
  const work=entries.flatMap(item=>item.rows).filter(row=>!row.kind||row.kind==='work');
  const best=work.reduce<typeof work[number]|null>((past,row)=>!past||Number(row.w)>Number(past.w)||Number(row.w)===Number(past.w)&&Number(row.r)>Number(past.r)?row:past,null);
  const delta=values.length>1?Math.round((values.at(-1)!-values[0])*100)/100:null;
  return createPortal(<Sheet title="История упражнения" onClose={close}>
    <h3>{name}</h3>
    <Tabs items={periods} value={String(period)} onChange={item=>setPeriod(Number(item))} label="Период упражнения"/>
    <Tabs items={metrics} value={metric} onChange={item=>setMetric(item as Metric)} label="Показатель"/>
    <div className="gym-stat-grid">
      <Card><small>Тренировок</small><b>{entries.length}</b></Card>
      <Card><small>Лучший подход</small><b>{best?best.w+' × '+best.r:'—'}</b></Card>
    </div>
    {values.length>0&&<div className="gym-chart-number"><strong>{formatNumber(values.at(-1)!)} <small>{metric==='reps'?'повт.':'кг'}</small></strong>
      {delta!==null&&<span>{delta>0?'+':''}{formatNumber(delta)} за период</span>}</div>}
    <Chart values={values} key={metric+':'+period} label="Динамика результатов"/>
    {points.length>0&&<div className="gym-chart-dates"><small>{shortDate(points[0].date)}</small><small>{shortDate(points.at(-1)!.date)}</small></div>}
    <small>Вес и повторы — максимум рабочих подходов за тренировку. Тоннаж включает все выполненные подходы.</small>
    <Card>
      <h3>{({insufficient:'Недостаточно данных',up:'Рост результатов',steady:'Стабильные результаты',down:'Снижение результатов'})[trend.status]}</h3>
      <p>{trend.change===null?'Нужно минимум 4 завершённые тренировки с рабочими подходами до 10 повторений.':(trend.change>0?'+':'')+trend.change+'% по оценке силы за последние 4 тренировки'}</p>
      <small>{({insufficient:'Продолжай записывать подходы.',up:'Сохраняй постепенную прогрессию.',steady:'Проверь динамику повторений, RIR и восстановление.',down:'Проверь сон, усталость и технику.'})[trend.status]}</small>
    </Card>
    {entries.length>0&&<h3>История подходов</h3>}
    {entries.slice().reverse().map(item=><details className="gym-card" key={item.id}><summary>{shortDate(item.date)} · {item.rows.length} подх. · {formatNumber(Math.round(item.volume))} кг</summary>
      {item.rows.map((row,index)=><div className="gym-history-row" key={index}><small>{index+1}. {row.kind==='warmup'?'Разминка':row.kind==='drop'?'Дроп':'Рабочий'}</small><b>{row.w} кг × {row.r}</b>
        {row.rir!==undefined&&row.rir!==''&&<small>RIR {row.rir}</small>}</div>)}</details>)}
  </Sheet>,document.body);
}
