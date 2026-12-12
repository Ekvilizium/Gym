import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { profile, settings, useRevision } from '../../data/db';
import { meals, measurements, water } from '../../data/diary';
import { activeSession, pausedSessions, plans, sessionHistory, startSession } from '../../data/workouts';
import { completedSets, sessionVolume } from '../../domain/analytics';
import { trainingAdvice } from '../../domain/coach';
import { localDate, relativeDate } from '../../domain/model';
import type { Routes } from '../../ui/routes';
import { Button, Card, Empty, Heading, Label, Metric, Page, Row } from '../../ui/theme';

function useTraining() {
  useRevision();
  const nav = useNavigation<NativeStackNavigationProp<Routes>>();
  const active = activeSession();
  const plan = plans().find(p => p.id === settings().activePlan && !p.archived);
  return { nav, active, plan };
}

export function Dashboard() {
  const { nav, active, plan } = useTraining();
  const date = new Date();
  const today = localDate(date);
  const start = relativeDate(-((date.getDay() + 6) % 7), date);
  const history = sessionHistory(start, today);
  const scheduled = plan?.days.find(day => day.weekday === date.getDay());
  const plannedDone = (dayId: string) => history.some(session => session.dayId === dayId && session.planId === plan?.id);
  const missed = plan?.days.filter(day => day.weekday != null && ((day.weekday + 6) % 7) < ((date.getDay() + 6) % 7) && !plannedDone(day.id));
  const next = plan?.days.filter(day => day.weekday != null && !plannedDone(day.id)).sort((a, b) => (a.weekday! - date.getDay() + 7) % 7 - (b.weekday! - date.getDay() + 7) % 7)[0];
  const name = profile().name;
  const weight = measurements('Вес')[0]?.value;
  const calories = meals(today).reduce((sum, item) => sum + item.calories, 0);
  const elapsed = (date.getDay() + 6) % 7;
  const coaching = trainingAdvice(history, sessionHistory(relativeDate(-7 - elapsed, date), relativeDate(-7, date)), missed?.length ?? 0);
  return <Page testID="today">
    <Heading title={name ? `Привет, ${name}` : 'Сегодня'} subtitle={date.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })} />
    <Card>
      <Label size={12} muted>{plan?.name ?? 'Тренировочный день'}</Label>
      <Label size={24} weight="800">{active?.title ?? (scheduled && !plannedDone(scheduled.id) ? scheduled.name : 'День восстановления')}</Label>
      {active ? <Button label="Продолжить тренировку" kind="primary" onPress={() => nav.navigate('Session', { id: active.id })} /> : scheduled && !plannedDone(scheduled.id) ?
        <Button label="Начать по программе" kind="primary" onPress={() => nav.navigate('Session', { id: startSession(plan, scheduled) })} /> : next && <Label muted>Следующая · {next.name}</Label>}
      {!active && <Button label="Свободная тренировка" onPress={() => nav.navigate('Session', { id: startSession() })} />}
    </Card>
    {!!missed?.length && <Card><Label weight="800">Пропущенные</Label>{missed.map(day => <Button key={day.id} label={day.name} disabled={!!active} onPress={() => nav.navigate('Session', { id: startSession(plan, day) })} />)}</Card>}
    <Card><Label size={18} weight="800">Эта неделя</Label><Row><Metric label="Тренировок" value={history.length} /><Metric label="Подходов" value={history.reduce((n, s) => n + completedSets(s), 0)} /><Metric label="Тоннаж, кг" value={Math.round(history.reduce((n, s) => n + sessionVolume(s), 0))} /></Row>
      {plan && <Label muted>Дней по программе · {plan.days.filter(d => plannedDone(d.id)).length} из {plan.days.length}</Label>}
    </Card>
    <Card><Row><Metric label="Калории сегодня" value={Math.round(calories)} /><Metric label="Вода, мл" value={water(today)} /><Metric label="Вес, кг" value={weight ?? '—'} /></Row></Card>
    <Card><Label weight="800">Рекомендация на сегодня</Label>{active ? <Label muted>Продолжи с первого незаписанного подхода.</Label> : coaching.map(message => <Label key={message} muted>{message}</Label>)}</Card>
  </Page>;
}

export function WorkoutHub() {
  const { nav, active, plan } = useTraining();
  const paused = pausedSessions();
  return <Page><Heading title="Тренировка" />
    {active ? <Button label="Продолжить текущую" kind="primary" onPress={() => nav.navigate('Session', { id: active.id })} /> : <Button label="Свободная тренировка" kind="primary" onPress={() => nav.navigate('Session', { id: startSession() })} />}
    <Row><Button label="Программы" onPress={() => nav.navigate('Programs')} /><Button label="Каталог упражнений" onPress={() => nav.navigate('Exercises')} /></Row>
    {!!paused.length && <Card><Label weight="800">Отложенные</Label>{paused.map(session => <Button key={session.id} label={`${session.title} · ${session.date}`} onPress={() => nav.navigate('Session', { id: session.id })} />)}</Card>}
    {plan ? <Card><Label size={21} weight="800">{plan.name}</Label>{plan.days.map(day => <Button key={day.id} label={`${day.name} · ${day.entries.length} упр.`} disabled={!!active} onPress={() => nav.navigate('Session', { id: startSession(plan, day) })} />)}</Card> : <Empty>Выбери программу или начни свободную тренировку.</Empty>}
  </Page>;
}
