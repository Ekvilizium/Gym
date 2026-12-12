import {ask} from './diary-dialog.js';
import {useState,useEffect} from 'react';
import type {TimedResult} from './exerciseMode';
import {Button,Card,ProgressBar,RollingValue} from './design/components';

const formatTime=(seconds:number)=>Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');

export default function TimedSet({id,target,cardio,save}:{id:string;target:number;cardio:boolean;save:(result:TimedResult)=>boolean}) {
  const key='gym-timed:'+id;
  const [clock,setClock]=useState<{elapsed:number;start:number}>(()=>{
    try{return JSON.parse(localStorage.getItem(key)||'null')||{elapsed:0,start:0};}
    catch{return {elapsed:0,start:0};}
  });
  const [now,setNow]=useState(Date.now());
  const [distance,setDistance]=useState('');
  const [resistance,setResistance]=useState('');
  useEffect(()=>{
    localStorage.setItem(key,JSON.stringify(clock));
    if(!clock.start)return;
    const timer=setInterval(()=>setNow(Date.now()),250);
    return()=>clearInterval(timer);
  },[clock,key]);
  const seconds=Math.max(0,Math.floor(clock.elapsed+(clock.start?Math.max(0,now-clock.start)/1000:0)));
  return <Card className="gym-timed-set">
    <div className="gym-timed-clock">
      <small>{target?'Цель · '+formatTime(target):'Без ограничения'}</small>
      <strong className="gym-rest-clock" aria-label={formatTime(seconds)}><RollingValue value={formatTime(seconds)}/></strong>
    </div>
    {target>0&&<ProgressBar max={target} value={Math.min(seconds,target)} label="Время подхода"/>}
    <div className="row">
      <Button icon="timer" onClick={()=>{
        const moment=Date.now();setNow(moment);
        setClock(value=>value.start?{elapsed:value.elapsed+(moment-value.start)/1000,start:0}:{...value,start:moment});
      }}>{clock.start?'Пауза':seconds>0?'Продолжить':'Старт'}</Button>
      <Button tone="quiet" onClick={async()=>{if(await ask('Сбросить время?','Сбросить'))setClock({elapsed:0,start:0});}}>Сбросить</Button>
    </div>
    <label>Фактическое время, сек.<input type="number" min="0" value={seconds} disabled={Boolean(clock.start)} onChange={event=>setClock({elapsed:Math.max(0,Number(event.target.value)||0),start:0})}/></label>
    {cardio&&<div className="gym-form-grid">
      <label>Дистанция, км<input type="number" min="0" step="any" value={distance} onChange={event=>setDistance(event.target.value)}/></label>
      <label>Сопротивление<input type="number" min="0" step="any" value={resistance} onChange={event=>setResistance(event.target.value)}/></label>
    </div>}
    <Button tone="primary" icon="check" className="gym-full-button" disabled={seconds<=0} onClick={()=>{
      if(save({seconds,distance:distance===''?undefined:Number(distance),resistance:resistance===''?undefined:Number(resistance)}))localStorage.removeItem(key);
    }}>Записать подход</Button>
  </Card>;
}
