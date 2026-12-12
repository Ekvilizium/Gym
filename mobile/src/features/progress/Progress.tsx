import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { measurements } from '../../data/diary';
import { plans, sessionHistory } from '../../data/workouts';
import { useRevision } from '../../data/db';
import { completedSets, entryVolume, isTimed, sessionVolume, workSets } from '../../domain/analytics';
import { findExercise, muscleGroups } from '../../domain/catalog';
import { localDate, relativeDate } from '../../domain/model';
import type { Routes } from '../../ui/routes';
import { Button, Card, Empty, Field, Heading, Label, Metric, Page, Row, useTheme } from '../../ui/theme';

type Point = { label: string; value: number };
export function Chart({ points, unit }: { points: Point[]; unit: string }) {
  const t = useTheme();
  const [target, setTarget] = useState<string>();
  const max = Math.max(...points.map(point => point.value), 1);
  const exact = points.find(point => point.label === target);
  if (!points.length) return <Label muted>Пока недостаточно данных.</Label>;
  return <View style={{ gap: 6 }}>
    <View style={{ height: 96, flexDirection: 'row', alignItems: 'flex-end', gap: 5 }}>
      {points.map(point => <Pressable key={point.label} accessibilityRole="button" accessibilityLabel={`${point.label}, ${point.value} ${unit}`} onPress={() => setTarget(point.label)} style={{ flex: 1, height: Math.max(5, 96 * point.value / max) }}><View style={{ flex: 1, borderRadius: 4, backgroundColor: target === point.label ? t.text : t.accent }} /></Pressable>)}
    </View><Label size={12} muted>{exact ? `${exact.label} · ${exact.value} ${unit}` : `${points[0].label} — ${points.at(-1)?.label}`}</Label>
  </View>;
}

const periods = [7, 30, 90] as const;
export function Progress() {
  useRevision();
  const nav = useNavigation<NativeStackNavigationProp<Routes>>();
  const [period, setPeriod] = useState<number>(30);
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('');
  const [plan, setPlan] = useState<string>();
  const sessions = sessionHistory(relativeDate(1 - period), localDate(), 250, plan);
  const entries = sessions.flatMap(s => s.entries.map(entry => ({ entry, date: s.date }))).filter(({ entry }) => entry.name.toLowerCase().includes(query.trim().toLowerCase()) && (!group || findExercise(entry.exerciseId)?.primary === group));
  const groups = new Map<string, { name: string; weight: number; reps: number; points: Point[] }>();
  for (const { entry, date } of [...entries].reverse()) {
    if (isTimed(entry.mode)) continue;
    const sets = workSets(entry);
    if (!sets.length) continue;
    const weight = Math.max(...sets.map(set => set.weight ?? 0));
    const reps = Math.max(...sets.map(set => set.reps ?? 0));
    const record = groups.get(entry.exerciseId) ?? { name: entry.name, weight: 0, reps: 0, points: [] };
    record.weight = Math.max(record.weight, weight);
    record.reps = Math.max(record.reps, reps);
    if (weight && !record.points.some(point => point.label === date)) record.points.push({ label: date, value: weight });
    groups.set(entry.exerciseId, record);
  }
  const daily = new Map<string, number>();
  for (const { entry, date } of [...entries].reverse()) daily.set(date, (daily.get(date) ?? 0) + entryVolume(entry));
  const previous = sessionHistory(relativeDate(1 - period * 2), relativeDate(-period), 250, plan).reduce((sum, s) => sum + sessionVolume(s), 0);
  const current = [...daily.values()].reduce((a, b) => a + b, 0);
  return <Page testID="progress"><Heading title="Прогресс" />
    <Row>{periods.map(days => <Button key={days} label={`${days} дн.`} kind={period === days ? 'primary' : 'secondary'} onPress={() => setPeriod(days)} />)}</Row>
    <Row><Button label="История и календарь" onPress={() => nav.navigate('History')} /><Button label="Нагрузка" onPress={() => nav.navigate('Recovery')} /></Row>
    <Field label="Найти упражнение" value={query} onChangeText={setQuery} />
    <Row>{[...muscleGroups.slice(0, 5), ...muscleGroups.slice(5)].map(name => <Button key={name} label={name} kind={group === name ? 'primary' : 'secondary'} onPress={() => setGroup(group === name ? '' : name)} />)}</Row>
    <Row>{plans().map(item => <Button key={item.id} label={item.name} kind={plan === item.id ? 'primary' : 'secondary'} onPress={() => setPlan(plan === item.id ? undefined : item.id)} />)}</Row>
    <Card><Row><Metric label="Тренировок" value={sessions.length} /><Metric label="Тоннаж, кг" value={Math.round(current)} /></Row>
      {!query && !group && <Label muted>Предыдущий период · {Math.round(previous)} кг</Label>}
      <Chart points={[...daily.entries()].slice(-14).map(([label, value]) => ({ label, value: Math.round(value) }))} unit="кг" />
    </Card>
    <Card><Label weight="800">Вес тела</Label><Chart points={measurements('Вес').filter(item => item.date >= relativeDate(1 - period)).slice(0, 14).reverse().filter((item, i, a) => !i || a[i - 1].date !== item.date).map(item => ({ label: item.date, value: item.value }))} unit="кг" /></Card>
    <Label size={21} weight="800">Рекорды по упражнениям</Label>
    {!groups.size && <Empty>Когда появятся выполненные рабочие подходы, здесь будут рекорды.</Empty>}
    {[...groups.entries()].slice(0, 35).map(([id, record]) => <Card key={id}><Label weight="800">{record.name}</Label><Row><Metric label="Макс. вес, кг" value={record.weight || '—'} /><Metric label="Макс. повторений" value={record.reps || '—'} /></Row><Chart points={record.points.slice(-12)} unit="кг" /></Card>)}
  </Page>;
}

export function History() {
  useRevision();
  const nav = useNavigation<NativeStackNavigationProp<Routes>>();
  const [month, setMonth] = useState(() => { const date = new Date(); date.setDate(1); return date; });
  const [selected, setSelected] = useState('');
  const [year, index] = [month.getFullYear(), month.getMonth()];
  const count = new Date(year, index + 1, 0).getDate();
  const sessions = sessionHistory(localDate(month), localDate(new Date(year, index + 1, 0)));
  const days = Array.from({ length: count }, (_, i) => localDate(new Date(year, index, i + 1)));
  return <Page><Heading title="История" subtitle={month.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' })} />
    <Row><Button label="Предыдущий месяц" onPress={() => { setMonth(new Date(year, index - 1, 1)); setSelected(''); }} /><Button label="Следующий" onPress={() => { setMonth(new Date(year, index + 1, 1)); setSelected(''); }} /></Row>
    <Card><Row>{days.map((date, i) => <Button key={date} label={`${i + 1}${sessions.some(s => s.date === date) ? ' ●' : ''}`} kind={date === selected ? 'primary' : 'secondary'} onPress={() => setSelected(date === selected ? '' : date)} />)}</Row></Card>
    {sessions.filter(s => !selected || s.date === selected).map(session => <Card key={session.id}><Label weight="800">{session.title}</Label><Label muted>{session.date} · {completedSets(session)} подходов · {Math.round(sessionVolume(session))} кг</Label><Button label="Открыть тренировку" onPress={() => nav.navigate('Session', { id: session.id })} /></Card>)}
    {!sessions.some(s => !selected || s.date === selected) && <Empty>На выбранную дату тренировок нет.</Empty>}
  </Page>;
}
