import {exerciseMedia} from './exercise-media';
import {Button,Card,Sheet,Skeleton} from './design/components';
import {EmptyState} from './design/screens';
import {Icon} from './design/icons';
import {readDiaryRaw,writeDiary} from './diary-store.js';
import {ExerciseRow} from './ExerciseSelect';
import {useState} from 'react';import ExerciseArt from './ExerciseArt';
const names=['Жим штанги лёжа','Жим гантелей на наклонной скамье','Сведение рук в кроссовере','Тяга верхнего блока','Горизонтальная тяга блока','Тяга Т-грифа с упором грудью','Жим гантелей сидя','Разведение гантелей в стороны','Обратная бабочка','Подъём гантелей на бицепс','Молотки с гантелями','Разгибание рук с канатом','Разгибание рук из-за головы','Приседания','Жим ногами','Болгарские выпады','Сгибание ног сидя','Разгибание ног','Ягодичный мост','Подъём на носки','Скручивания на блоке','Отжимания','Подтягивания','Тяга гантели в наклоне','Скручивания','Французский жим'];
type Block=[string,number[]];const push:Block=['Жимовые',[0,1,6,7,11]],pull:Block=['Тяговые',[3,4,8,9,10]],legs:Block=['Ноги',[13,14,16,19,20]],upper:Block=['Верх тела',[0,3,4,6,9,11]],lower:Block=['Низ тела',[14,15,16,18,19]],full:Block=['Всё тело',[14,0,3,6,18,20]],fullB:Block=['Всё тело B',[13,1,4,7,16,20]],glute:Block=['Ягодицы',[18,15,14,16]],gluteB:Block=['Ягодицы B',[18,13,15,19]],chest:Block=['Грудь',[0,1,2,11]],back:Block=['Спина',[3,4,5,8,9]],arms:Block=['Руки',[9,10,11,12]],shoulder:Block=['Плечи',[6,7,8,12]],quad:Block=['Квадрицепсы',[13,14,17,19]],home:Block=['Дома',[21,23,15,18,24]],db:Block=['Гантели',[1,23,6,15,9,25]],core:Block=['Всё тело и пресс',[14,21,4,18,20,24]];
type Template={name:string;audience:string;goal:string;level:string;blocks:Block[];cover:number;equipment:string;mode?:string};
const t=(name:string,audience:string,goal:string,level:string,blocks:Block[],cover:number,equipment='Зал',mode='normal'):Template=>({name,audience,goal,level,blocks,cover,equipment,mode});
export const templates=[t('Старт в зале','Женские','Общая форма','Начальный',[full,fullB,full],18),t('Снижение веса · силовая база','Женские','Снижение веса','Начальный',[full,core,fullB],14),t('Ягодицы · 3 дня','Женские','Ягодицы','Средний',[glute,upper,gluteB],18),t('Ягодицы и ноги · 4 дня','Женские','Ягодицы','Средний',[glute,upper,lower,upper],15),t('Верх и низ · 4 дня','Женские','Общая форма','Средний',[upper,lower,upper,glute],14),t('Ноги и квадрицепсы','Женские','Ноги','Средний',[quad,upper,glute],17),t('Верх тела и осанка','Женские','Спина','Начальный',[upper,lower,back],4),t('Дома · гантели','Женские','Общая форма','Начальный',[db,home,db],6,'Гантели и скамья'),t('Силовая база · 3 дня','Мужские','Сила','Начальный',[full,fullB,full],0,'Зал','strength'),t('Масса · Full Body','Мужские','Набор массы','Начальный',[full,fullB,full],0),t('Масса · верх/низ','Мужские','Набор массы','Средний',[upper,lower,upper,legs],0),t('Push Pull Legs · 3 дня','Мужские','Набор массы','Средний',[push,pull,legs],6),t('Push Pull Legs · 6 дней','Мужские','Набор массы','Продвинутый',[push,pull,legs,push,pull,legs],5),t('Грудь в приоритете','Мужские','Грудь','Средний',[chest,back,legs,upper],0),t('Широкая спина','Мужские','Спина','Средний',[back,push,legs,pull],3),t('Плечи в приоритете','Мужские','Плечи','Средний',[shoulder,pull,legs,push],7),t('Руки в приоритете','Мужские','Руки','Средний',[arms,legs,upper,arms],9),t('Мощные ноги','Мужские','Ноги','Средний',[quad,upper,lower],14),t('Классический сплит · 5 дней','Мужские','Набор массы','Продвинутый',[chest,back,legs,shoulder,arms],1),t('Сохранение мышц при снижении веса','Мужские','Снижение веса','Средний',[upper,lower,fullB],0),t('Два дня в неделю','Универсальные','Общая форма','Начальный',[full,fullB],14),t('Гантели · всё тело','Универсальные','Общая форма','Начальный',[db,db,db],23,'Гантели и скамья'),t('Силовая · верх/низ','Универсальные','Сила','Средний',[upper,lower,upper,legs],0,'Зал','strength'),t('Корпус и общая форма','Универсальные','Пресс','Начальный',[core,fullB,core],20)];
templates.push(...([
['Пресс · короткая тренировка','Пресс',[20,24],20],
['Грудь · базовый комплекс','Грудь',[0,1,2],0],
['Спина · короткая тренировка','Спина',[3,4,5],3],
['Плечи · три пучка','Плечи',[6,7,8],7],
['Бицепс · короткая тренировка','Бицепс',[9,10],9],
['Трицепс · короткая тренировка','Трицепс',[11,12],11],
['Ягодицы · короткая тренировка','Ягодицы',[18,15],18],
['Квадрицепсы · короткая тренировка','Ноги',[14,17],14],
['Задняя поверхность бедра','Ноги',[16,18],16],
['Икры · короткая тренировка','Икры',[19],19],
['Руки · бицепс и трицепс','Руки',[9,11,10],9],
['Грудь · дома','Грудь',[21,1],1]
] as [string,string,number[],number][]).map(([name,goal,ids,cover])=>t(name,'Точечные тренировки',goal,'Начальный',[[goal,ids]],cover,name==='Грудь · дома'?'Гантели и скамья':'Зал')));
const coverPhotos:Record<string,string>={"Жим штанги лёжа":"Barbell_Bench_Press_-_Medium_Grip","Жим гантелей под углом 30°":"Incline_Dumbbell_Press","Тяга верхнего блока":"Close-Grip_Front_Lat_Pulldown","Горизонтальная тяга блока":"Seated_Cable_Rows","Сведение рук в кроссовере":"Cable_Crossover","Разведение гантелей в стороны":"Side_Lateral_Raise","Разгибание рук с канатом":"Triceps_Pushdown_-_Rope_Attachment","Разгибание рук из-за головы":"Cable_Rope_Overhead_Triceps_Extension","Подъём гантелей на бицепс":"Dumbbell_Bicep_Curl","Жим ногами":"Leg_Press","Подтягивания или тяга верхнего блока":"Pullups","Тяга Т-грифа с упором грудью":"Lying_T-Bar_Row","Жим гантелей на наклонной скамье":"Incline_Dumbbell_Press","Жим гантелей сидя":"Dumbbell_Shoulder_Press","Обратная бабочка":"Reverse_Flyes","Подъём EZ-штанги на бицепс":"EZ-Bar_Curl","Молотки с гантелями":"Hammer_Curls","Разгибание рук на блоке":"Triceps_Pushdown","Сгибание ног сидя":"Seated_Leg_Curl","Приседания или гакк-приседания":"Barbell_Squat","Болгарские выпады":"Split_Squat_with_Dumbbells","Разгибание ног":"Leg_Extensions","Ягодичный мост":"Barbell_Hip_Thrust","Подъём на носки":"Standing_Calf_Raises","Скручивания на блоке":"Cable_Crunch","Приседания":"Barbell_Squat","Тяга гантели в наклоне":"One-Arm_Dumbbell_Row"};function coverUrl(p:Template){const id=coverPhotos[names[p.cover]]||'Dumbbell_Shoulder_Press';return exerciseMedia(id+'/0.jpg')}
const schedule:Record<number,string[]>={1:['Понедельник'],2:['Понедельник','Четверг'],3:['Понедельник','Среда','Пятница'],4:['Понедельник','Вторник','Четверг','Пятница'],5:['Понедельник','Вторник','Среда','Пятница','Суббота'],6:['Понедельник','Вторник','Среда','Четверг','Пятница','Суббота']};
function days(p:Template){return p.blocks.map(([focus,ids],i)=>({id:'d'+i,name:schedule[p.blocks.length][i]+' · '+focus,focus,ex:ids.map((n,j)=>({id:'e'+j,name:names[n],sets:p.level==='Начальный'?2:3,reps:p.mode==='strength'&&j<2?'5–6':n===20||n===24?'12–15':j<2?'8–10':'10–15'}))}))}
function TemplateCover({template}:{template:Template}) {
  const [status,setStatus]=useState<'loading'|'ready'|'unavailable'>('loading');
  return <div className="gym-program-cover">
    {status==='loading'&&<Skeleton label="Загружаем фото программы"/>}
    {status!=='ready'&&<Icon name="lift"/>}
    {status!=='unavailable'&&<img loading="lazy" decoding="async" src={coverUrl(template)} alt={template.name+' — пример упражнения'}
      style={{opacity:status==='ready'?1:0}} onLoad={()=>setStatus('ready')} onError={()=>setStatus('unavailable')}/>}
  </div>;
}

export default function TemplateCatalog({onAdd}:{onAdd:()=>void}) {
  const [filter,setFilter]=useState('Все');
  const [goal,setGoal]=useState('Все');
  const [selected,setSelected]=useState<Template|null>(null);
  const [error,setError]=useState('');
  const filtered=templates.filter(item=>(filter==='Все'||item.audience===filter)&&(goal==='Все'||item.goal===goal));
  function add(template:Template) {
    try {
      const raw=readDiaryRaw();
      const state=JSON.parse(raw||'null');
      if(state?.version!==3||!Array.isArray(state.plans))throw Error();
      const id=crypto.randomUUID();
      state.plans.push({id,name:template.name,days:days(template)});state.active=id;
      writeDiary(state,raw);setSelected(null);onAdd();
    } catch {setError('Не удалось сохранить программу.');}
  }
  return <section>
    <div className="gym-form-grid">
      <label>Категория<select aria-label="Категория программы" value={filter} onChange={event=>setFilter(event.target.value)}>
        {['Все','Женские','Мужские','Универсальные','Точечные тренировки'].map(item=><option key={item} value={item}>{item==='Все'?'Все категории':item}</option>)}
      </select></label>
      <label>Цель<select aria-label="Цель тренировки" value={goal} onChange={event=>setGoal(event.target.value)}>
        {['Все',...new Set(templates.map(item=>item.goal))].map(item=><option key={item} value={item}>{item==='Все'?'Все цели':item}</option>)}
      </select></label>
    </div>
    <div className="gym-program-shelf">{filtered.map(template=><Card key={template.name}>
      <TemplateCover template={template}/><h3>{template.name}</h3>
      <small>{template.level} · {template.blocks.length===1?'Короткий комплекс':template.blocks.length+' дн./нед.'} · {template.equipment}</small>
      <p>{template.goal}</p>
      <Button className="gym-full-button" onClick={()=>{setError('');setSelected(template);}}>Посмотреть</Button>
    </Card>)}</div>
    {!filtered.length&&<EmptyState title="Подходящих шаблонов нет"><Button onClick={()=>{setFilter('Все');setGoal('Все');}}>Сбросить фильтры</Button></EmptyState>}
    {selected&&<Sheet title={selected.name} onClose={()=>setSelected(null)}>
      <ExerciseArt name={names[selected.cover]}/>
      <p>{selected.level} · {selected.equipment}</p>
      {selected.blocks.length===1&&<p>Короткий комплекс можно выполнить отдельно или добавить к основной тренировке.</p>}
      {selected.goal==='Снижение веса'&&<p>Силовые помогают сохранять мышцы; снижение веса зависит от энергетического баланса.</p>}
      <p>Начни с веса, с которым остаётся запас 2–3 повторения. Отдыхай 90–180 секунд, после тяжёлых подходов — дольше.</p>
      {days(selected).map(day=><details className="gym-card" key={day.id}>
        <summary>{day.name}</summary>{day.ex.map(exercise=><ExerciseRow key={exercise.id} name={exercise.name} caption={exercise.name+' · '+exercise.sets+' × '+exercise.reps}/>)}
      </details>)}
      {error&&<p role="alert">{error}</p>}
      <Button tone="primary" onClick={()=>add(selected)}>Добавить и выбрать программу</Button>
    </Sheet>}
    <details><summary>Источники и методика</summary>
      <p><a href="https://www.muscleandfitness.com/workout-plan/workouts/workout-routines/complete-mf-beginners-training-guide-plan/" target="_blank" rel="noreferrer">Muscle & Fitness · тренировочные сплиты</a></p>
      <p><a href="https://cdn.muscleandstrength.com/workouts/10-week-upper-lower-workout-for-women" target="_blank" rel="noreferrer">Muscle & Strength · верх и низ тела</a></p>
      <p><a href="https://cdn.muscleandstrength.com/workouts/muscle-and-strength-womens-workout" target="_blank" rel="noreferrer">Muscle & Strength · женские программы</a></p>
      <p><a href="https://acsm.org/wp-content/uploads/2026/03/Resistance-Training-Position-Stand-infographic.pdf" target="_blank" rel="noreferrer">ACSM · рекомендации по силовым тренировкам</a></p>
    </details>
  </section>;
}
