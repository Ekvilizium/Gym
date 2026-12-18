import {Insights} from './Insights'
import {completed,diary,work as working,advice,settings,identity} from './training'
import {useState} from 'react';
import ExerciseHistory from './ExerciseHistory';
import {loadState} from './storage';
import {assisted,volume,suggest,type SetRow} from './engine';
import {Button,Card,Chart,Chip,ProgressBar,Tabs} from './design/components';
import {Destination,EmptyState,ScreenHeading,formatNumber,shortDate} from './design/screens';

const periods = [{id:'7',label:'7 дн.'},{id:'30',label:'30 дн.'},{id:'90',label:'90 дн.'},{id:'0',label:'Всё'}];
const iso = (date:Date) => date.toLocaleDateString('sv-SE');

function Heatmap({dates}: {dates:string[]}) {
  const now = new Date();
  const today = iso(now);
  const start = new Date(now);
  start.setDate(now.getDate()-(now.getDay()+6)%7-11*7);
  const counts = new Map<string,number>();
  for (const date of dates) counts.set(date,(counts.get(date)??0)+1);
  const days = Array.from({length:84},(_,index)=>{
    const date = new Date(start);
    date.setDate(start.getDate()+index);
    const key = iso(date);
    return {key,value:key>today?-1:counts.get(key)??0};
  });
  const activeDays = days.filter(day=>day.value>0).length;
  return <Card className="gym-heatmap-card">
    <div className="gym-section-title"><h2>12 недель</h2><small>{shortDate(days[0].key)} — {shortDate(today)}</small></div>
    <div className="gym-heatmap" role="img" aria-label={'Дней с тренировкой: '+activeDays+' за последние 12 недель'}>
      {days.map(({key,value})=><span key={key} data-level={Math.min(3,value)} title={shortDate(key)+(value>0?' · '+value+' тренировок':'')} aria-hidden="true"/>)}
    </div>
    <small>{activeDays ? 'Дней с тренировкой: '+activeDays : 'Завершённые тренировки появятся на календаре'}</small>
  </Card>;
}

export default function Progress({navigate}: {navigate:(screen:string)=>void}) {
  const [historyName,setHistoryName] = useState('');
  const [exerciseName,setExerciseName] = useState('');
  const [period,setPeriod] = useState(30);
  let state;
  try {state=loadState();} catch {return <EmptyState title="Не удалось прочитать историю"><Button onClick={()=>navigate('home')}>Открыть «Сегодня»</Button></EmptyState>;}
  const all=completed(diary());const cfg=settings();
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate()-period+1);
  const start = iso(cutoff);
  const sessions = all.filter(item=>!period||item.date>=start);
  const byName = new Map<string,{rows:SetRow[];weights:{date:string;value:number}[]}>();
  for (const session of sessions) {
    for (const exercise of session.ex) {
      if (assisted(exercise.name)) continue;
      const rows = exercise.rows.filter(row=>working(row)&&Number(row.w)>0&&Number(row.r)>0);
      if (!rows.length) continue;
      const name=[...byName.keys()].find(n=>identity(n)===identity(exercise.name))||exercise.name;const series = byName.get(name) ?? {rows:[],weights:[]};
      series.rows.push(...rows);
      const work = rows.filter(row=>!row.kind||row.kind==='work');
      if (work.length) series.weights.push({date:session.date,value:Math.max(...work.map(row=>Number(row.w)))});
      byName.set(name,series);
    }
  }
  const selectedName = byName.has(exerciseName) ? exerciseName : byName.keys().next().value ?? '';
  const points = (byName.get(selectedName)?.weights ?? []).slice().reverse();
  const newest = points.at(-1);
  const delta = newest && points.length>1 ? newest.value-points[0].value : null;
  const records = [...byName].map(([name,{rows}])=>{
    const weight = Math.max(...rows.map(row=>Number(row.w)));
    const estimate = Math.max(...rows.filter(row=>Number(row.r)<=10).map(row=>Number(row.w)*(Number(row.r)===1?1:1+Number(row.r)/30)),0);
    return {name,weight,estimate};
  });
  const latest = new Map(sessions.slice().reverse().flatMap(session=>session.ex.slice().reverse().map(exercise=>[exercise.name,exercise] as const)));
  const peakVolume = Math.max(1,...sessions.map(volume));
  return <section className="gym-progress-page" inert={Boolean(historyName)}>
    <ScreenHeading title="Прогресс"/>
    <Tabs items={periods} value={String(period)} onChange={value=>setPeriod(Number(value))} label="Период истории"/>
    <div className="gym-stat-grid">
      <Card><small>Тренировки</small><b>{sessions.length}</b></Card>
      <Card><small>Тоннаж, кг</small><b>{formatNumber(Math.round(sessions.reduce((sum,item)=>sum+volume(item),0)))}</b></Card>
    </div>
    {byName.size ? <Card className="gym-exercise-chart">
      <h2>Рабочий вес</h2>
      <label>Упражнение<select value={selectedName} onChange={event=>setExerciseName(event.target.value)}>
        {[...byName.keys()].map(name=><option key={name}>{name}</option>)}
      </select></label>
      {newest && <div className="gym-chart-number"><strong>{formatNumber(newest.value)} <small>кг</small></strong>{delta!==null && <span>{delta>0?'+':''}{formatNumber(delta)} кг за период</span>}</div>}
      <Chart key={selectedName+':'+period} values={points.map(item=>item.value)} label={'Динамика рабочего веса: '+selectedName}/>
      {newest && <div className="gym-chart-dates"><small>{shortDate(points[0].date)}</small>{points.length>1&&<small>{shortDate(newest.date)}</small>}</div>}
      <Button tone="quiet" icon="history" onClick={()=>setHistoryName(selectedName)}>История упражнения</Button>
    </Card> : <EmptyState title="Пока мало данных для графика"><Button tone="quiet" onClick={()=>navigate('home')}>Записать тренировку</Button></EmptyState>}
    {sessions.length>0 && <Card><details>
      <summary>Тоннаж по тренировкам</summary>
      {sessions.slice(0,12).reverse().map((item,index)=><div className="gym-volume-row" key={item.date+':'+index}>
        <div className="gym-section-title"><small>{shortDate(item.date)}</small><b>{formatNumber(Math.round(volume(item)))} кг</b></div>
        <ProgressBar value={volume(item)} max={peakVolume} label={'Тоннаж '+shortDate(item.date)}/>
      </div>)}
    </details></Card>}
    <Insights/>
    <Heatmap dates={all.map(item=>item.date)}/>
    <Destination icon="calendar" title="Календарь тренировок" onClick={()=>navigate('calendar')}/>
    <Destination icon="lift" title="Нагрузка по мышцам" detail="Объём и 3D-карта" onClick={()=>navigate('recovery')}/>
    {records.length>0 && <section>
      <h2>Рекорды за период</h2>
      <div className="gym-record-strip">
        {records.map(({name,weight,estimate})=><Card key={name}>
          <Chip state="record">Максимум</Chip><h3>{name}</h3><strong>{formatNumber(weight)} кг</strong>
          {estimate>0 && <small>Оценка 1ПМ · {formatNumber(Math.round(estimate*10)/10)} кг</small>}
          <Button tone="quiet" onClick={()=>setHistoryName(name)}>История</Button>
        </Card>)}
      </div>
      <small>Оценка 1ПМ рассчитана по формуле Эпли для подходов до 10 повторений.</small>
    </section>}
    {cfg.auto!==false&&latest.size>0 && <section><h2>Рекомендации нагрузки</h2>{[...latest].map(([name,exercise])=>{
      const next=advice(exercise,cfg);
      return <Card key={name}><h3>{name}</h3><p>{next ? next.weight+' кг · '+(next.increase?'Можно попробовать прибавить':'Сохрани вес') : 'Недостаточно данных'}</p></Card>;
    })}</section>}
    {historyName && <ExerciseHistory name={historyName} close={()=>setHistoryName('')}/>}
  </section>;
}
