import {useState} from 'react';
import {ask} from './diary-dialog.js';
import {readDiaryRaw} from './diary-store.js';
import {openCurrentWorkout,selectWorkout} from './workout-context';
import {removeDraft,confirmDraftRemoval,clearDraftTimer,moveDraft} from './drafts';
import {loadState} from './storage';
import {volume} from './engine';
import {Button,Card,Sheet} from './design/components';
import {Destination,PageAction,ScreenHeading,formatNumber,shortDate} from './design/screens';
import {Icon} from './design/icons';

type Day = {id:string;name:string;focus?:string;ex:{name:string;sets?:number}[]};
type Plan = {id:string;name:string;days:Day[]};
const iso = (date: Date) => date.toLocaleDateString('sv-SE');
const weekdays = ['воскресенье','понедельник','вторник','среда','четверг','пятница','суббота'];

export default function Home({navigate}: {navigate:(screen:string)=>void}) {
  const [,refresh] = useState(0);
  const [error,setError] = useState('');
  const [panel,setPanel] = useState<'days'|'draft'|null>(null);
  const state = loadState();
  const raw = state as ({active?:string;plans:Plan[]}|null);
  const plans = raw?.plans ?? [];
  const plan = plans.find(item=>item.id===raw?.active) ?? plans[0];
  const now = new Date();
  const today = iso(now);
  const monday = new Date(now);
  monday.setDate(now.getDate()-(now.getDay()+6)%7);
  const weekStart = iso(monday);
  const entries = Object.entries(state?.sessions ?? {});
  const draft = entries.filter(([key,session]) => {
    const [,pid,did] = key.split('|');
    return !session.finished && pid===plan?.id && plan?.days.some(day=>day.id===did)
      && session.ex.some(exercise=>exercise.rows.some(row=>row.done || String(row.w??'').trim()!=='' || String(row.r??'').trim()!==''));
  }).sort((a,b)=>b[1].date.localeCompare(a[1].date))[0];
  const doneThisWeek = (id:string) => entries.some(([key,session]) => {
    const [,pid,did] = key.split('|');
    return pid===plan?.id && did===id && session.finished && session.date>=weekStart && session.date<=today;
  });
  const scheduled = plan?.days.find(day=>day.name.toLowerCase().startsWith(weekdays[now.getDay()]));
  const missed = plan?.days.filter(day=>{
    const index = weekdays.findIndex(value=>day.name.toLowerCase().startsWith(value));
    return index>=0 && (index+6)%7<(now.getDay()+6)%7 && !doneThisWeek(day.id);
  }).sort((a,b)=>(weekdays.findIndex(day=>b.name.toLowerCase().startsWith(day))+6)%7-(weekdays.findIndex(day=>a.name.toLowerCase().startsWith(day))+6)%7)[0];
  const next = scheduled && !doneThisWeek(scheduled.id) ? scheduled : missed;
  const draftDay = draft && plan?.days.find(day=>day.id===draft[0].split('|')[2]);
  const completed = entries.filter(([,session])=>session.finished && session.date<=today);
  const week = Array.from({length:7},(_,index)=>{
    const date = new Date(monday);
    date.setDate(monday.getDate()+index);
    const value = iso(date);
    return {date,value,done:completed.some(([,session])=>session.date===value)};
  });
  const distance = (date:string) => (Date.parse(today)-Date.parse(date))/86400000;
  const recent = completed.filter(([,session])=>distance(session.date)<7);
  const lastWeek = completed.filter(([,session])=>distance(session.date)>=7 && distance(session.date)<14);
  const moved = Math.round(recent.reduce((sum,[,session])=>sum+volume(session),0));
  const difference = moved-Math.round(lastWeek.reduce((sum,[,session])=>sum+volume(session),0));
  const available = Boolean(plan?.days.length);
  const daysUntil = (day:Day) => {
    const index=weekdays.findIndex(value=>day.name.toLowerCase().startsWith(value));
    return index<0 ? 8 : (index-now.getDay()+6)%7+1;
  };
  const upcoming = plan?.days.slice().sort((a,b)=>daysUntil(a)-daysUntil(b))[0];
  const headline = draft ? 'Продолжи тренировку' : next ? next===missed ? 'Пропущенная тренировка' : 'День тренировки' : available ? 'День отдыха' : 'Начни с программы';
  const primary = draft ? 'Продолжить тренировку' : next ? 'Начать тренировку' : available ? 'Выбрать тренировку' : 'Создать программу';

  function start(day?: Day) {
    if (day) selectWorkout(today,day.id,undefined,false);
    else if (draft) selectWorkout(draft[1].date,draft[0].split('|')[2],draft[0].split('|')[1],true);
    else if (next) selectWorkout(today,next.id,undefined,false);
    else if (available) {setPanel('days');return;}
    else {navigate('plans');return;}
    localStorage.setItem('gym-focus-open','1');
    navigate('workout');
  }

  async function action(move: boolean) {
    if (!draft) return;
    const expected = readDiaryRaw();
    const approved = move ? await ask('Перенести тренировку на сегодня? Подходы и заметки сохранятся.','Перенести') : await confirmDraftRemoval();
    if (!approved) return;
    try {
      if (move) await moveDraft(draft[0],today,expected);
      else await removeDraft(draft[0],expected);
      clearDraftTimer(draft[0]);
      setPanel(null);
      setError('');
      if (move) {
        selectWorkout(today,draft[0].split('|')[2],draft[0].split('|')[1]);
        localStorage.setItem('gym-focus-open','1');
        navigate('workout');
      } else refresh(value=>value+1);
    } catch {setError(move ? 'Не удалось перенести тренировку на сегодня.' : 'Не удалось отменить тренировку.');}
  }

  return <section className="gym-home">
    <ScreenHeading title="Сегодня" detail={now.toLocaleDateString('ru-RU',{weekday:'long',day:'numeric',month:'long'})}/>
    <Card className="gym-today-card">
      <div className="gym-today-context"><span>{plan?.name ?? 'Программа тренировок'}</span><span aria-hidden="true"><Icon name="lift"/></span></div>
      <h2>{headline}</h2>
      <p>{draft ? (draftDay?.name ?? 'Тренировка') + ' · ' + shortDate(draft[1].date)
        : next ? [next.name,next.focus].filter(Boolean).join(' · ') : upcoming ? 'Следующая · '+upcoming.name : 'Добавь дни и упражнения.'}</p>
      {error && <p role="alert">{error}</p>}
      {(draft || next) && <Button tone="quiet" className="gym-full-button" onClick={()=>setPanel(draft ? 'draft' : 'days')}>{draft ? 'Действия с черновиком' : 'Выбрать другую тренировку'}</Button>}
    </Card>
    <section className="gym-home-week" aria-label="На этой неделе">
      <div className="gym-section-title"><h2>На этой неделе</h2><Button tone="quiet" icon="calendar" aria-label="Календарь тренировок" onClick={()=>navigate('calendar')}/></div>
      <div className="gym-week-strip">
        {week.map(({date,value,done})=><div key={value} aria-label={shortDate(value)+(done?', тренировка завершена':'')}
          className={(value===today?'gym-week-today ':'')+(done?'gym-week-done':'')}>
          <span>{date.toLocaleDateString('ru-RU',{weekday:'short'})}</span><strong>{date.getDate()}</strong><i aria-hidden="true"/>
        </div>)}
      </div>
    </section>
    <Destination icon="history" title={moved ? formatNumber(moved)+' кг за 7 дней' : 'Прогресс тренировок'}
      detail={moved ? (difference>0?'+':'')+formatNumber(difference)+' кг к предыдущим 7 дням' : 'Объём появится после первой тренировки'} onClick={()=>navigate('progress')}/>
    <Button tone="quiet" className="gym-full-button" onClick={()=>{openCurrentWorkout();localStorage.setItem('gym-focus-open','0');navigate('workout');}}>Открыть журнал подходов</Button>
    <PageAction><Button tone="primary" icon="lift" className="gym-full-button" onClick={()=>start()}>{primary}</Button></PageAction>
    {panel && <Sheet title={panel==='days'?'Выбрать тренировку':'Черновик тренировки'} onClose={()=>setPanel(null)}>
      {panel==='days' && plan?.days.map(day=><Destination key={day.id} icon="lift" title={day.name}
        detail={day.ex.length+' упр.'+(doneThisWeek(day.id)?' · Уже выполнена на этой неделе':'')} onClick={()=>start(day)}/>)}
      {panel==='draft' && draft && <>
        {draft[1].date<today && <Button onClick={()=>void action(true)}>Перенести на сегодня</Button>}
        <Button className="gym-destructive" onClick={()=>void action(false)}>Отменить тренировку</Button>
      </>}
    </Sheet>}
  </section>;
}
