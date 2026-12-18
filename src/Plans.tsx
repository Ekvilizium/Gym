import {useRef,useState} from 'react';
import type {FormEvent,PointerEvent} from 'react';
import {ask} from './diary-dialog.js';
import {readDiaryRaw,writeDiary} from './diary-store.js';
import {modeOf,timed,targetSeconds,defaults,type Mode} from './exerciseMode';
import ExerciseSelect,{ExerciseRow,Preview} from './ExerciseSelect';
import TemplateCatalog from './TemplateCatalog';
import {extras} from './exerciseCatalog';
import {Button,Card,Sheet,Tabs} from './design/components';
import {Destination,EmptyState,PageAction,ScreenHeading} from './design/screens';

import {Options} from './Planner'
import {weekday,names,identity,type Training,type Plan as TrainingPlan,type Prescription} from './training'
type Exercise=Prescription & {id?:string;name:string;sets:number;reps:string;mode?:Mode;seconds?:number};
type Day={weekday?:number;id:string;name:string;focus:string;ex:Exercise[]};
type Plan={id:string;name:string;days:Day[]};
type Data={training?:Training;plans:Plan[];active:string;version:number};
type Drag={pointer:number;day:string;index:number;start:number;row:HTMLElement;target:number;targetRow?:HTMLElement};
const read=():Data=>JSON.parse(readDiaryRaw()||'{}');
const uid=()=>crypto.randomUUID();
const sections=[{id:'mine',label:'Мои программы'},{id:'templates',label:'Шаблоны'}];
const modes=[['strength','Вес и повторения'],['body','Собственный вес'],['cardio','Кардио'],['time','На время'],['interval','Интервалы']];

export default function Plans({openLibrary}:{openLibrary:()=>void}) {
  const [tab,setTab]=useState('mine');
  const [expanded,setExpanded]=useState('');
  const [photo,setPhoto]=useState('');
  const [notice,setNotice]=useState('');
  const [,refresh]=useState(0);
  const [draft,setDraft]=useState<Plan|null>(null);
  const [error,setError]=useState('');
  const drag=useRef<Drag|null>(null);
  const state=read();
  const names=[...new Set([...extras.map(item=>item[0]),...state.plans.flatMap(plan=>plan.days.flatMap(day=>day.ex.map(exercise=>exercise.name))),
    ...(draft?.days.flatMap(day=>day.ex.map(exercise=>exercise.name))??[])])].filter(Boolean).sort((a,b)=>a.localeCompare(b,'ru'));

  function commit(change:(next:Data)=>void) {
    try {
      const raw=readDiaryRaw();
      const next=JSON.parse(raw||'{}') as Data;
      if(next.version!==3||!Array.isArray(next.plans)) throw Error('Invalid state');
      change(next);writeDiary(next,raw);refresh(value=>value+1);setError('');return true;
    } catch {setError('Не удалось сохранить программу.');return false;}
  }

  function edit(change:(next:Plan)=>void) {
    setDraft(plan=>{
      if(!plan)return plan;
      const next=structuredClone(plan);change(next);return next;
    });
  }

  function order(day:string,from:number,to:number) {
    if(from===to)return;
    edit(next=>{
      const list=next.days.find(item=>item.id===day)?.ex;
      if(list && from>=0 && from<list.length && to>=0 && to<list.length) list.splice(to,0,list.splice(from,1)[0]);
    });
    setExpanded('');
  }

  function beginDrag(event:PointerEvent<HTMLButtonElement>,day:string,index:number) {
    if(!event.isPrimary||event.button!==0)return;
    const row=event.currentTarget.closest<HTMLElement>('[data-sort-row]');
    if(!row)return;
    drag.current={pointer:event.pointerId,day,index,start:event.clientY,row,target:index};
    event.currentTarget.setPointerCapture(event.pointerId);
    row.classList.add('gym-sort-active');
  }

  function moveDrag(event:PointerEvent<HTMLButtonElement>) {
    const current=drag.current;
    if(!current||event.pointerId!==current.pointer)return;
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches) current.row.style.transform='translateY('+(event.clientY-current.start)+'px)';
    const next=document.elementFromPoint(event.clientX,event.clientY)?.closest<HTMLElement>('[data-sort-row]');
    if(!next||next.dataset.sortDay!==current.day)return;
    current.targetRow?.classList.remove('gym-sort-target');
    current.targetRow=next;
    current.target=Number(next.dataset.sortRow);
    next.classList.add('gym-sort-target');
  }

  function endDrag(event:PointerEvent<HTMLButtonElement>) {
    const current=drag.current;
    if(!current||event.pointerId!==current.pointer)return;
    drag.current=null;
    current.row.classList.remove('gym-sort-active');
    current.row.style.transform='';
    current.targetRow?.classList.remove('gym-sort-target');
    if(event.type==='pointerup')order(current.day,current.index,current.target);
  }

  function chooseDraft(plan:Plan) {
    setDraft(plan);setExpanded('');setError('');window.scrollTo(0,0);
  }

  function addPlan() {
    chooseDraft({id:uid(),name:'',days:[{id:uid(),name:'День 1',focus:'',ex:[]}]});
  }

  function save(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(!draft)return;
    if(!draft.name.trim()||!draft.days.length||draft.days.some(day=>!day.name.trim()||!day.ex.length||
      day.ex.some(exercise=>!exercise.name.trim()||!exercise.reps.trim()||!Number.isInteger(exercise.sets)||exercise.sets<1||exercise.sets>30))) {
      setError('Заполни название, добавь упражнения в каждый день и укажи повторения и 1–30 подходов.');
      window.scrollTo(0,0);
      return;
    }
    if(commit(next=>{
      const index=next.plans.findIndex(plan=>plan.id===draft.id);
      if(index<0){next.plans.push(draft);next.active=draft.id;}
      else if(draft.id!=='base'){
 const versions=((next.training??={}).versions??=[])
 versions.unshift(next.plans[index] as TrainingPlan);versions.splice(12)
 next.plans[index]={...draft,revision:((next.plans[index] as Plan&{revision?:number}).revision||1)+1} as Plan
 }
      else throw Error('Protected plan');
    })){
      setNotice('Программа «'+draft.name+'» сохранена.');setDraft(null);
    }
    window.scrollTo(0,0);
  }

  if(draft) return <section>
    <ScreenHeading title="Редактор программы"/>
    {error && <p role="alert">{error}</p>}
    <form className="gym-plans-editor" noValidate onSubmit={save}>
      <Card><label>Название программы<input required value={draft.name} onChange={event=>edit(next=>{next.name=event.target.value;})}/></label></Card>
      {draft.days.map((day,index)=><details className="card plan-day" key={day.id}
        ref={element=>{if(element && index===0 && !element.dataset.initialized){element.open=true;element.dataset.initialized='1';}}}>
        <summary><strong>{day.name||'День '+(index+1)}</strong><small>{day.ex.length} упр. · {day.ex.reduce((count,exercise)=>count+(exercise.sets||0),0)} подх.</small></summary>
        <details className="plan-day-settings">
          <summary>Настройки дня</summary>
          <label>День недели<select value={weekday(day)} onChange={e=>edit(next=>{next.days[index].weekday=+e.target.value})}><option value="-1">Без привязки</option>{names.map((n,i)=><option key={i} value={i}>{n}</option>)}</select></label><label>Название дня<input value={day.name} onChange={event=>edit(next=>{next.days[index].name=event.target.value;})}/></label>
          <label>Акцент тренировки<input value={day.focus} onChange={event=>edit(next=>{next.days[index].focus=event.target.value;})}/></label>
          <Button tone="quiet" className="gym-destructive" onClick={async()=>{if(await ask('Удалить этот день из программы?','Удалить'))edit(next=>next.days.splice(index,1));}}>Удалить день</Button>
        </details>
        {day.ex.map((exercise,position)=>{
          const key=day.id+':'+(exercise.id||position);
          return <div className="plan-compact-ex" key={key} data-sort-row={position} data-sort-day={day.id}>
            <div className="plan-compact-row">
              <Button icon="grip" tone="quiet" className="gym-drag-handle" aria-label={'Перетащить: '+exercise.name}
                onPointerDown={event=>beginDrag(event,day.id,position)} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}
                onKeyDown={event=>{if(event.key==='ArrowUp'||event.key==='ArrowDown'){event.preventDefault();order(day.id,position,position+(event.key==='ArrowUp'?-1:1));}}}/>
              <Button tone="quiet" className="plan-ex-title" onClick={()=>setExpanded(value=>value===key?'':key)}>
                <strong>{exercise.name||'Выбрать упражнение'}</strong><small>{exercise.sets} × {timed(exercise)?targetSeconds(exercise)+' сек.':exercise.reps}</small>
              </Button>
              <Button icon="eye" aria-label={'Фото '+exercise.name} onClick={()=>setPhoto(exercise.name)}/>
              <Button icon="settings" aria-label={'Настройки '+exercise.name} aria-expanded={expanded===key} onClick={()=>setExpanded(value=>value===key?'':key)}/>
            </div>
            {expanded===key && <div className="plan-ex-settings">
              <ExerciseSelect names={names} value={exercise.name} onChange={name=>edit(next=>Object.assign(next.days[index].ex[position],{...defaults(name),movementId:identity(name)}))}/>
              <Options item={exercise} change={v=>edit(next=>Object.assign(next.days[index].ex[position],v))}/><label>Тип упражнения<select value={modeOf(exercise)} onChange={event=>edit(next=>{next.days[index].ex[position].mode=event.target.value as Mode;})}>
                {modes.map(([value,label])=><option key={value} value={value}>{label}</option>)}
              </select></label>
              <div className="gym-form-grid">
                <label>Подходы<input type="number" min="1" max="30" value={exercise.sets} onChange={event=>edit(next=>{next.days[index].ex[position].sets=Number(event.target.value);})}/></label>
                {timed(exercise)
                  ? <label>Цель, сек.<input type="number" min="0" value={targetSeconds(exercise)} onChange={event=>edit(next=>{next.days[index].ex[position].seconds=Math.max(0,Number(event.target.value)||0);})}/></label>
                  : <label>Повторения<input value={exercise.reps} onChange={event=>edit(next=>{next.days[index].ex[position].reps=event.target.value;})}/></label>}
              </div>
              <div className="row">
                <Button icon="arrowUp" aria-label="Переместить выше" disabled={!position} onClick={()=>order(day.id,position,position-1)}/>
                <Button icon="arrowDown" aria-label="Переместить ниже" disabled={position===day.ex.length-1} onClick={()=>order(day.id,position,position+1)}/>
                <Button tone="quiet" className="gym-destructive" onClick={()=>{edit(next=>next.days[index].ex.splice(position,1));setExpanded('');}}>Удалить упражнение</Button>
              </div>
            </div>}
          </div>;
        })}
        <ExerciseSelect names={names} value="" onChange={name=>edit(next=>next.days[index].ex.push({id:uid(),...defaults(name)}))}
          onAddMany={items=>edit(next=>next.days[index].ex.push(...items.map(name=>({id:uid(),...defaults(name)}))))}/>
      </details>)}
      <Button icon="plus" onClick={()=>edit(next=>next.days.push({id:uid(),name:'День '+(next.days.length+1),focus:'',ex:[]}))}>Добавить день</Button>
      <div className="row gym-plans-save"><Button tone="primary" type="submit">Сохранить программу</Button>
        <Button tone="quiet" onClick={async()=>{if(await ask('Отменить несохранённые изменения?','Отменить')){setDraft(null);setError('');}}}>Отмена</Button></div>
    </form>
    {photo && <Sheet title={photo} onClose={()=>setPhoto('')}><Preview name={photo}/></Sheet>}
  </section>;

  return <section>
    <ScreenHeading title="Программы"/>
    <Tabs items={sections} value={tab} onChange={setTab} label="Раздел программ"/>
    {notice && <p role="status">{notice}</p>}{error && <p role="alert">{error}</p>}
    {tab==='templates' ? <TemplateCatalog onAdd={()=>{refresh(value=>value+1);setTab('mine');setNotice('Готовая программа добавлена и выбрана.');window.scrollTo(0,0);}}/> : <>
      {state.plans.length===0 && <EmptyState title="Программ пока нет"><Button onClick={()=>setTab('templates')}>Выбрать шаблон</Button></EmptyState>}
      {state.plans.slice().sort((a,b)=>Number(b.id===state.active)-Number(a.id===state.active)).map(plan=><Card className="gym-plans-card" key={plan.id} data-active={state.active===plan.id}>
        {state.active===plan.id && <small className="gym-active-plan">Активная программа</small>}
        <h2>{plan.name}</h2>
        <small>{plan.days.length} дн. · {plan.days.reduce((count,day)=>count+day.ex.length,0)} упр.</small>
        {plan.days.map(day=><details key={day.id}>
          <summary>{day.name} · {day.ex.length} упр.</summary>
          {day.ex.map((exercise,index)=><ExerciseRow key={exercise.id??index} name={exercise.name} caption={exercise.name+' · '+exercise.sets+' × '+exercise.reps}/>)}
        </details>)}
        <div className="row">
          {state.active!==plan.id && <Button disabled={!plan.days.length} onClick={()=>commit(next=>{next.active=plan.id;})}>Выбрать</Button>}
          <Button onClick={()=>chooseDraft({...structuredClone(plan),id:uid(),name:plan.name+' — копия'})}>Копировать</Button>
          {plan.id!=='base' && <Button onClick={()=>chooseDraft(structuredClone(plan))}>Изменить</Button>}
        </div>
        {plan.id!=='base' && <details><summary>Управление программой</summary>
          <Button tone="quiet" className="gym-destructive" onClick={async()=>{if(await ask('Удалить программу? История тренировок сохранится.','Удалить'))commit(next=>{next.plans=next.plans.filter(item=>item.id!==plan.id);if(next.active===plan.id)next.active='base';});}}>Удалить программу</Button>
        </details>}
      </Card>)}
      <Destination icon="lift" title="Библиотека упражнений" detail="Техника и избранное" onClick={openLibrary}/>
      <PageAction><Button tone="primary" className="gym-full-button" icon="plus" onClick={addPlan}>Создать программу</Button></PageAction>
    </>}
  </section>;
}
