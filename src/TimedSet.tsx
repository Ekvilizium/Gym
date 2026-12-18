import {ask} from './diary-dialog.js';
import {useState,useEffect} from 'react';
import type {TimedResult} from './exerciseMode';
import {Button,Card,ProgressBar,RollingValue} from './design/components';

const formatTime=(seconds:number)=>Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');

export default function TimedSet({id,target,cardio,save}:{id:string;target:number;cardio:boolean;save:(result:TimedResult)=>boolean}) {
  const key='gym-timed:'+sessionStorage.getItem('gym-workout-owner')+':'+id;
  const [clock,setClock]=useState<{elapsed:number;start:number}>(()=>{
    try{return JSON.parse(localStorage.getItem(key)||'null')||{elapsed:0,start:0};}
    catch{return {elapsed:0,start:0};}
  });
  const [now,setNow]=useState(Date.now());
  const [incline,slope]=useState(""),[pulse,bpm]=useState("");const [distance,setDistance]=useState('');
  const [resistance,setResistance]=useState('');
  useEffect(()=>{
    localStorage.setItem(key,JSON.stringify(clock));
    if(!clock.start)return;
    const tick=()=>setNow(Date.now());
    tick();
    const timer=setInterval(tick,250);
    window.addEventListener('pageshow',tick);
    document.addEventListener('visibilitychange',tick);
    return()=>{clearInterval(timer);window.removeEventListener('pageshow',tick);document.removeEventListener('visibilitychange',tick)};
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
      <label>Наклон, %<input type="number" value={incline} onChange={e=>slope(e.target.value)}/></label><label>Пульс, уд/мин<input type="number" min="0" value={pulse} onChange={e=>bpm(e.target.value)}/></label><label>Сопротивление<input type="number" min="0" step="any" value={resistance} onChange={event=>setResistance(event.target.value)}/></label>
    </div>}
    <Button tone="primary" icon="check" className="gym-full-button" disabled={seconds<=0||+distance<0||+resistance<0||+pulse<0||+pulse>260} onClick={()=>{
      if(save({seconds,incline:incline?+incline:undefined,pulse:pulse?+pulse:undefined,distance:distance===''?undefined:Number(distance),resistance:resistance===''?undefined:Number(resistance)}))localStorage.removeItem(key);
    }}>Записать подход</Button>
  </Card>;
}
