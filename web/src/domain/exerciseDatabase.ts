import catalogue from './catalog.json';
import type { Mode } from './exerciseMode';
export const aliases: Record<string, string> = {
  'Жим штанги лёжа': 'Barbell_Bench_Press_-_Medium_Grip',
  'Жим гантелей под углом 30°': 'Incline_Dumbbell_Press',
  'Тяга верхнего блока': 'Close-Grip_Front_Lat_Pulldown',
  'Горизонтальная тяга блока': 'Seated_Cable_Rows',
  'Сведение рук в кроссовере': 'Cable_Crossover',
  'Разведение гантелей в стороны': 'Side_Lateral_Raise',
  'Разгибание рук с канатом': 'Triceps_Pushdown_-_Rope_Attachment',
  'Разгибание рук из-за головы': 'Cable_Rope_Overhead_Triceps_Extension',
  'Подъём гантелей на бицепс': 'Dumbbell_Bicep_Curl',
  'Жим ногами': 'Leg_Press',
  'Подтягивания или тяга верхнего блока': 'Pullups',
  'Тяга Т-грифа с упором грудью': 'Lying_T-Bar_Row',
  'Жим гантелей на наклонной скамье': 'Incline_Dumbbell_Press',
  'Жим гантелей сидя': 'Dumbbell_Shoulder_Press',
  'Обратная бабочка': 'Reverse_Flyes',
  'Подъём EZ-штанги на бицепс': 'EZ-Bar_Curl',
  'Молотки с гантелями': 'Hammer_Curls',
  'Разгибание рук на блоке': 'Triceps_Pushdown',
  'Сгибание ног сидя': 'Seated_Leg_Curl',
  'Приседания или гакк-приседания': 'Barbell_Squat',
  'Болгарские выпады': 'Split_Squat_with_Dumbbells',
  'Разгибание ног': 'Leg_Extensions',
  'Ягодичный мост': 'Barbell_Hip_Thrust',
  'Подъём на носки': 'Standing_Calf_Raises',
  'Скручивания на блоке': 'Cable_Crunch',
  Подтягивания: 'Pullups',
  'Тяга гантели в наклоне': 'One-Arm_Dumbbell_Row',
  Отжимания: 'Pushups',
  'Махи гантелями в стороны': 'Side_Lateral_Raise',
  'Сгибания рук с гантелями': 'Dumbbell_Bicep_Curl',
  Молотки: 'Hammer_Curls',
  'Французский жим': 'EZ-Bar_Skullcrusher',
  Приседания: 'Barbell_Squat',
  Планка: 'Plank',
  Скручивания: 'Crunches',
};
export type CatalogItem = {
  name: string;
  english: string;
  id: string;
  primary: string;
  secondary: string[];
  images: string[];
  equipment: string;
  category: string;
  mode: Mode;
};
export const database = catalogue as CatalogItem[];
export const equipmentLabels: Record<string, string> = {
  barbell: 'Штанга',
  dumbbell: 'Гантели',
  machine: 'Тренажёры',
  cable: 'Блоки',
  'body only': 'Свой вес',
  bands: 'Резинки',
  kettlebells: 'Гири',
  'e-z curl bar': 'EZ-штанга',
  'exercise ball': 'Фитбол',
  'foam roll': 'Ролик',
  'medicine ball': 'Медбол',
  other: 'Другое',
};
export const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^a-zа-я0-9іїєґ]+/gi, ' ')
    .trim();
const byId = new Map(database.map((x) => [x.id, x]));
const index = new Map<string, CatalogItem>();
const synonyms = new Map<string, string[]>();
for (const item of database) {
  index.set(normalize(item.name), item);
  if (item.english) index.set(normalize(item.english), item);
}
for (const [name, id] of Object.entries(aliases)) {
  const item = byId.get(id);
  if (item) {
    index.set(normalize(name), item);
    synonyms.set(id, [...(synonyms.get(id) || []), name]);
  }
}
let custom = new Map<string, CatalogItem>();
/** Подключает свои упражнения пользователя к поиску и определению мышц. */
export function setPersonal(list: Omit<CatalogItem, 'images' | 'english' | 'category'>[]) {
  custom = new Map(list.map((x) => [normalize(x.name), { ...x, images: [], english: '', category: 'strength' }]));
}
export function lookup(n: string) {
  const key = normalize(n);
  return custom.get(key) || index.get(key);
}
export const equipmentOf = (n: string) => equipmentLabels[lookup(n)?.equipment || 'other'] || 'Другое';
export const personalNames = () => [...custom.values()].map((x) => x.name);
export const displayName = (n: string) => lookup(n)?.name || n;
export function catalogNames(names: string[]) {
  return [...new Set([...names.map(displayName), ...personalNames()])];
}
const rules: [RegExp, string][] = [
  [/гравитрон/, 'гравитрон assisted pull up dips противовес'],
  [/хаммер|рычажн/, 'хаммер хамер hammer strength рычажный'],
  [/смит/, 'смит smith машина смита'],
  [/бабочк/, 'пек дек пекдек pec deck бабочка'],
  [/кроссовер/, 'кроссовер кросовер блок cable'],
  [/пуловер/, 'пулловер pullover'],
  [/молот/, 'молоток hammer'],
  [/болгар/, 'болгарский сплит присед'],
  [/брусь/, 'брусья dips'],
  [/тяга верхнего блока/, 'вертикальная тяга лат пулдаун lat pulldown'],
  [/горизонтальная тяга|тяга горизонтального блока/, 'горизонтальный блок тяга сидя к поясу seated row'],
  [/ягодичный мост/, 'хип траст хиптраст hip thrust'],
  [/эллип/, 'орбитрек орбитрэк эллипсоид эллипс'],
  [/гребн/, 'гребля rowing эргометр'],
  [/беговой дорожке|бег на дорожке/, 'беговая дорожка treadmill'],
  [/пресс|скручиван/, 'пресс'],
  [/жим.*лежа/, 'жим лежа bench press'],
  [/тяга каната к лицу/, 'фейспул face pull'],
  [/сгибание рук|сгибания рук|молотк/, 'бицепс'],
  [/разгибание рук|французский жим/, 'трицепс'],
  [/подтягиван/, 'турник подтягивания'],
  [/жим.*плеч|армейский жим/, 'жим вверх плечи дельты'],
  [/супермен/, 'супермэн суперман супермен'],
  [/разведение ног/, 'отведение бедра абдуктор'],
  [/сведение ног/, 'приведение бедра аддуктор'],
  [/тяга.*т грифа/, 'т гриф тяга т образного грифа'],
];
const cache = new WeakMap<CatalogItem, string>();
function tokens(x: CatalogItem) {
  const hit = cache.get(x);
  if (hit) return hit;
  const base = normalize(
    [
      x.name,
      x.english,
      x.primary,
      x.equipment,
      equipmentLabels[x.equipment],
      ...(synonyms.get(x.id) || []),
      x.mode === 'cardio' ? 'кардио' : '',
      x.category === 'stretching' ? 'растяжка' : '',
    ].join(' '),
  );
  const result =
    base +
    ' ' +
    rules
      .filter(([re]) => re.test(base))
      .map(([, v]) => v)
      .join(' ');
  cache.set(x, result);
  return result;
}
export function matchesExercise(n: string, q: string) {
  if (!q.trim()) return true;
  const x = lookup(n),
    haystack = x ? tokens(x) : normalize(n);
  return normalize(q)
    .split(' ')
    .filter((w) => !['на', 'в', 'с', 'для', 'из', 'по', 'и', 'от'].includes(w))
    .every((w) => {
      if (haystack.includes(w)) return true;
      const root = w.replace(
        /(иями|ьями|ями|ами|ого|ему|ому|ной|ыми|ение|ания|ий|ый|ая|ое|ие|ых|ой|ом|ов|ах|ам|ям|ы|и|а|я|е|у|ь)$/,
        '',
      );
      return root.length >= 3 && haystack.includes(root);
    });
}

/** Стабильный идентификатор упражнения: id каталога, иначе нормализованное имя. */
export const identity = (name: string) => lookup(name)?.id || 'custom:' + name.trim().toLowerCase().replaceAll('ё', 'е');
export const byIdentity = (id: string) => byId.get(id) || [...custom.values()].find((x) => x.id === id);
export const allExercises = () => [...custom.values(), ...database];
const localMedia = new Set(['Barbell_Bench_Press_-_Medium_Grip','Barbell_Hip_Thrust','Barbell_Squat','Cable_Crossover','Cable_Crunch','Cable_Rope_Overhead_Triceps_Extension','Close-Grip_Front_Lat_Pulldown','Dumbbell_Bicep_Curl','Dumbbell_Shoulder_Press','EZ-Bar_Curl','Hammer_Curls','Incline_Dumbbell_Press','Leg_Extensions','Leg_Press','Lying_T-Bar_Row','Pullups','Reverse_Flyes','Seated_Cable_Rows','Seated_Leg_Curl','Side_Lateral_Raise','Split_Squat_with_Dumbbells','Standing_Calf_Raises','Triceps_Pushdown','Triceps_Pushdown_-_Rope_Attachment']);
/** Фото фаз упражнения: 24 базовых лежат в приложении (доступны офлайн), остальные — из открытой базы. */
export const exerciseImage = (path: string) => localMedia.has(path.split('/')[0]) ? '/exercise-media/' + path
  : 'https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises/' + path;
