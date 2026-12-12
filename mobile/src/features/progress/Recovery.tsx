import { useState } from 'react';
import Svg, { Circle, Path } from 'react-native-svg';
import { useRevision } from '../../data/db';
import { sessionHistory } from '../../data/workouts';
import { entryVolume, workSets } from '../../domain/analytics';
import { findExercise, muscleGroups } from '../../domain/catalog';
import { localDate, relativeDate } from '../../domain/model';
import { Button, Card, Empty, Heading, Label, Metric, Page, Row, useTheme } from '../../ui/theme';

const regions = [
  ['M36 30 L49 27 L49 48 L32 45Z M64 30 L51 27 L51 48 L68 45Z', 'Грудь', 'Спина'],
  ['M28 29 L36 28 L33 43 L24 46Z M72 29 L64 28 L67 43 L76 46Z', 'Плечи', 'Плечи'],
  ['M25 47 L32 46 L29 65 L19 67Z M75 47 L68 46 L71 65 L81 67Z', 'Бицепс', 'Трицепс'],
  ['M37 50 L63 50 L60 72 L40 72Z', 'Пресс', 'Спина'],
  ['M38 75 L62 75 L65 91 L35 91Z', 'Ноги', 'Ягодицы'],
  ['M34 93 L48 93 L47 122 L32 123Z M66 93 L52 93 L53 122 L68 123Z', 'Ноги', 'Ноги'],
  ['M32 126 L46 125 L44 151 L32 153Z M68 126 L54 125 L56 151 L68 153Z', 'Икры', 'Икры'],
] as const;

export function Recovery() {
  useRevision();
  const t = useTheme();
  const [rear, setRear] = useState(false);
  const [period, setPeriod] = useState(7);
  const [group, setGroup] = useState('Грудь');
  const stats = new Map<string, { sets: number; size: number; date: string; names: Set<string> }>();
  for (const session of sessionHistory(relativeDate(1 - period), localDate())) {
    for (const entry of session.entries) {
      const primary = findExercise(entry.exerciseId)?.primary ?? 'Другие';
      const sets = workSets(entry).length;
      if (!sets) continue;
      const data = stats.get(primary) ?? { sets: 0, size: 0, date: session.date, names: new Set<string>() };
      data.sets += sets; data.size += entryVolume(entry); data.names.add(entry.name); stats.set(primary, data);
    }
  }
  const selected = stats.get(group);
  return <Page><Heading title="Нагрузка" subtitle="Выполненные подходы по основным мышцам" />
    <Row><Button label="Спереди" kind={!rear ? 'primary' : 'secondary'} onPress={() => setRear(false)} /><Button label="Сзади" kind={rear ? 'primary' : 'secondary'} onPress={() => setRear(true)} />{[7, 30].map(n => <Button key={n} label={`${n} дней`} kind={period === n ? 'primary' : 'secondary'} onPress={() => setPeriod(n)} />)}</Row>
    <Card><Svg viewBox="0 0 100 160" width="100%" height={270}><Circle cx="50" cy="15" r="10" fill={t.raised} />
      {regions.map(([d, front, back]) => { const region = rear ? back : front; return <Path key={d} d={d} fill={region === group ? t.accent : stats.has(region) ? t.muted : t.raised} onPress={() => setGroup(region)} />; })}
    </Svg></Card>
    <Row>{[...muscleGroups, 'Другие'].map(name => <Button key={name} label={name} kind={group === name ? 'primary' : 'secondary'} onPress={() => setGroup(name)} />)}</Row>
    {selected ? <Card><Label weight="800">{group}</Label><Row><Metric label="Подходов" value={selected.sets} /><Metric label="Тоннаж, кг" value={Math.round(selected.size)} /></Row><Label muted>Последняя нагрузка · {selected.date}</Label><Label>{[...selected.names].join(' · ')}</Label></Card> : <Empty>За выбранный период нет выполненных подходов для группы «{group}».</Empty>}
    <Label muted>Карта описывает историю тренировок. Для оценки готовности также учитывай сон, самочувствие и боль.</Label>
  </Page>;
}
