import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Button, Card, changeView, Chart, Chip, ProgressBar, ProgressRing, Sheet, Skeleton, Stepper, Tabs, UndoToast} from './components';
import {IconSprite} from './icons';
import './workout.css';
import './showcase.css';

const themes = [{id:'dark',label:'Тёмная'},{id:'light',label:'Светлая'}];
const views = [{id:'controls',label:'Форма'},{id:'progress',label:'Прогресс'},{id:'feedback',label:'Панели'}];

function Showcase() {
  const [theme,setTheme] = useState('dark');
  const [view,setView] = useState('controls');
  const [weight,setWeight] = useState('62.5');
  const [reps,setReps] = useState('8');
  const [sheet,setSheet] = useState(false);
  const [removed,setRemoved] = useState(false);
  const [undo,setUndo] = useState(false);
  const [progress,setProgress] = useState(68);
  return <><IconSprite/><main className="gym-design-demo" inert={sheet}>
    <header><h1>Компоненты Gym</h1><Tabs items={themes} value={theme} label="Тема" onChange={id => {document.documentElement.dataset.theme=id;setTheme(id);}}/></header>
    <Tabs items={views} value={view} label="Компоненты" onChange={id => changeView(() => setView(id))}/>
    <div className="gym-demo-view" style={{viewTransitionName:'gym-view'}}>
      {view === 'controls' && <div className="gym-demo-stack gym-view-in" key={view}>
        <Card><h2>Кнопки</h2><div className="gym-demo-buttons"><Button tone="primary" icon="check">Записать</Button><Button icon="eye">Техника</Button><Button disabled>Недоступно</Button></div></Card>
        <section><h2>Степперы</h2><div className="gym-stepper-grid"><Stepper label="Вес" value={weight} onChange={setWeight} unit="кг" step={2.5} min={0}/><Stepper label="Повторения" value={reps} onChange={setReps} step={1} min={1}/></div></section>
        <Card><h2>Подходы</h2><div className="gym-set-chips"><Chip state="done" animated>1</Chip><Chip state="current">2</Chip><Chip>3</Chip><Chip>4</Chip><Chip state="record" animated>Рекорд</Chip></div></Card>
      </div>}
      {view === 'progress' && <div className="gym-demo-stack gym-view-in" key={view}>
        <Card className="gym-demo-progress"><h2>Выполнено</h2><ProgressBar value={progress}/><ProgressRing value={progress} label="Выполнено">{progress}%</ProgressRing>
          <Button icon="plus" onClick={() => setProgress(value => value === 100 ? 0 : Math.min(100,value+8))}>Изменить значение</Button></Card>
        <Card><h2>Рабочий вес</h2><Chart values={[55,55,57.5,56,60,60,62.5,67.5]} label="Рабочий вес вырос с 55 до 67,5 кг"/></Card>
      </div>}
      {view === 'feedback' && <div className="gym-demo-stack gym-view-in" key={view}>
        <Card><h2>Нижняя панель</h2><Button icon="more" onClick={() => setSheet(true)}>Открыть действия</Button></Card>
        <Card><h2>Удаление и отмена</h2>{!removed ? <Button onClick={() => {setRemoved(true);setUndo(true);}}>Убрать упражнение</Button> : <Button onClick={() => setRemoved(false)}>Добавить упражнение</Button>}</Card>
        {undo && <UndoToast message="Упражнение убрано" onUndo={() => {setRemoved(false);setUndo(false);}} onDismiss={() => setUndo(false)}/>}
        <Card><h2>Загружаем технику</h2><Skeleton label="Загружаем фото"/></Card>
      </div>}
    </div>
  </main>{sheet && <Sheet title="Действия с упражнением" onClose={() => setSheet(false)}><Button icon="notes" onClick={() => setSheet(false)}>Написать заметку</Button><Button icon="swap" onClick={() => setSheet(false)}>Заменить упражнение</Button></Sheet>}</>;
}

createRoot(document.getElementById('root')!).render(<Showcase/>);
