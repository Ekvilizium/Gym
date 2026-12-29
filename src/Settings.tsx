import {readDiaryRaw,writeDiary} from './diary-store.js';
import {useState} from 'react';
import {Button,Card,Tabs} from './design/components';
import {ScreenHeading} from './design/screens';

type SettingsData={rest:number;theme?:string;accent?:string;version?:number;[key:string]:unknown};
const themes=[{id:'dark',label:'Тёмная'},{id:'light',label:'Светлая'}];

export function applyAppearance(state:SettingsData) {
  document.documentElement.dataset.theme=state.theme==='light'?'light':'dark';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content',state.theme==='light'?'#f6f5f2':'#0b0b0c');
  document.documentElement.dataset.accent=['lime','blue','orange'].includes(state.accent||'')?state.accent!:'lime';
}

export default function Settings() {
  const [state,setState]=useState<SettingsData>(()=>JSON.parse(readDiaryRaw()||'{}'));
  const [error,setError]=useState('');
  function update(patch:Partial<SettingsData>) {
    try {
      const raw=readDiaryRaw();
      const next={...JSON.parse(raw||'{}'),...patch};
      if(next.version!==3)throw Error();
      writeDiary(next,raw);setState(next);applyAppearance(next);setError('');
    } catch {setError('Не удалось сохранить настройки.');}
  }
  return <section className="gym-settings-stack">
    <ScreenHeading title="Настройки"/>
    {error&&<p role="alert">{error}</p>}
    <Card>
      <h2>Тема</h2>
      <Tabs items={themes} value={state.theme==='light'?'light':'dark'} onChange={theme=>update({theme})} label="Цветовая тема"/>
    </Card>
    <Card>
      <h2>Отдых между подходами</h2>
      <label>Длительность · {state.rest||90} сек.<input type="range" min="10" max="300" step="5" value={state.rest||90} onChange={event=>update({rest:Number(event.target.value)})}/></label>
      <div className="row">{[60,90,120,180].map(value=><Button key={value} tone={state.rest===value?'primary':'secondary'} aria-pressed={state.rest===value} onClick={()=>update({rest:value})}>{value} с</Button>)}</div>
    </Card>
  </section>;
}
