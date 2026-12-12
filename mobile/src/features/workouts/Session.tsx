import { useEffect, useState } from 'react';
import { Alert, AppState, Modal, View } from 'react-native';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import * as Haptics from 'expo-haptics';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { id, settings, useRevision } from '../../data/db';
import { addEntry, addSet, changeSession, getSession, patchEntry, previousEntries, removeEntry, removeSet, saveSet, saveTimer, shiftEntry, timer } from '../../data/workouts';
import { completedSets, isTimed, nextSet, remainingSeconds, sessionVolume, suggestedLoad } from '../../domain/analytics';
import { defaultEntry } from '../../domain/catalog';
import type { SessionEntry, SetResult } from '../../domain/model';
import { syncRestAlert } from '../../services/rest';
import { Button, Card, Empty, Field, Heading, Label, Metric, Page, Row, useTheme } from '../../ui/theme';
import type { Routes } from '../../ui/routes';
import { ExercisePicker } from '../exercises/Exercises';

const asNumber = (text: string) => text.trim() === '' ? null : Number(text.replace(',', '.'));
const toText = (v: number | null) => v === null ? '' : String(v);
const kinds = { work: 'Рабочий', warmup: 'Разминка', drop: 'Дроп', failure: 'До отказа' } as const;

function Rest({ session }: { session: string }) {
  const t = useTheme();
  const end = timer()?.ends ?? 0;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    setNow(Date.now());
    if (!end) return;
    const interval = setInterval(() => setNow(Date.now()), 500);
    const state = AppState.addEventListener('change', () => setNow(Date.now()));
    return () => { clearInterval(interval); state.remove(); };
  }, [end]);
  const left = remainingSeconds(end, now);
  if (!left) return null;
  const adjust = (seconds: number) => { saveTimer(session, seconds ? end + seconds * 1000 : 0); void syncRestAlert(); };
  return <View style={{ backgroundColor: t.panel, padding: 8, borderBottomColor: t.border, borderBottomWidth: 1 }}><Row>
    <Metric label="Отдых" value={`${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`} />
    <Button label="−15 с" onPress={() => adjust(-15)} /><Button label="+15 с" onPress={() => adjust(15)} /><Button label="Стоп" onPress={() => adjust(0)} />
  </Row></View>;
}

function SetEditor({ entry, result, index, previous, onChange, onDone, onRemove, editable }: { entry: SessionEntry; result: SetResult; index: number; previous?: SetResult; onChange: (set: SetResult, refresh?: boolean) => void; onDone: () => void; onRemove: () => void; editable: boolean }) {
  const [details, setDetails] = useState(false);
  const [started, setStarted] = useState<number | null>(null);
  const timed = isTimed(entry.mode);
  const t = useTheme();
  const prefs = settings();
  const factor = prefs.units === 'lb' ? 2.2046226218 : 1;
  const edit = (key: 'weight' | 'reps' | 'seconds' | 'rir' | 'rpe', input: string) => {
    const value = asNumber(input);
    if (value !== null && (!Number.isFinite(value) || value < 0)) return;
    onChange({ ...result, [key]: key === 'weight' && value !== null ? Math.round(value / factor * 1000) / 1000 : value });
  };
  return <Card style={{ backgroundColor: t.bg }}>
    <Row><Label weight="800">{index + 1}. {kinds[result.kind]}</Label>{result.done && <Label color={t.accent}>Выполнен</Label>}</Row>
    {previous?.done && <Label size={12} muted>Раньше · {timed ? `${previous.seconds} с` : `${Math.round((previous.weight ?? 0) * factor * 10) / 10} × ${previous.reps}`}</Label>}
    <Row>{timed ? <Field key={result.id + ':time'} label="Секунды" keyboardType="number-pad" defaultValue={toText(result.seconds)} editable={editable && !result.done} onChangeText={text => edit('seconds', text)} /> : <>
      <Field key={result.id + ':weight'} label={`Вес, ${prefs.units === 'kg' ? 'кг' : 'фунты'}`} keyboardType="decimal-pad" defaultValue={result.weight === null ? '' : String(Math.round(result.weight * factor * 100) / 100)} editable={editable && !result.done} onChangeText={text => edit('weight', text)} />
      <Field key={result.id + ':reps'} label="Повторения" keyboardType="number-pad" defaultValue={toText(result.reps)} editable={editable && !result.done} onChangeText={text => edit('reps', text)} />
    </>}</Row>
    {editable && <>
      {details && <><Row>{Object.entries(kinds).map(([key, label]) => <Button key={key} label={label} kind={key === result.kind ? 'primary' : 'secondary'} onPress={() => onChange({ ...result, kind: key as SetResult['kind'] })} />)}</Row>
        <Row><Field label="RIR" keyboardType="decimal-pad" defaultValue={toText(result.rir)} onChangeText={text => edit('rir', text)} /><Field label="RPE" keyboardType="decimal-pad" defaultValue={toText(result.rpe)} onChangeText={text => edit('rpe', text)} /></Row>
        <Field label="Заметка" defaultValue={result.note} onChangeText={note => onChange({ ...result, note })} />
        <Button label="Удалить подход" kind="danger" onPress={onRemove} />
      </>}
      <Row>
        {timed && !result.done && <Button label={started === null ? 'Засечь время' : 'Записать время'} onPress={() => { if (started === null) setStarted(Date.now()); else { onChange({ ...result, seconds: Math.max(1, Math.round((Date.now() - started) / 1000)) }, true); setStarted(null); } }} />}
        {!!previous?.done && !result.done && <Button label="Как в прошлый раз" onPress={() => onChange({ ...result, weight: previous.weight, reps: previous.reps, seconds: previous.seconds }, true)} />}
        <Button label={details ? 'Скрыть детали' : 'Детали'} onPress={() => setDetails(!details)} />
        <Button label={result.done ? 'Отменить отметку' : 'Готово'} kind={result.done ? 'secondary' : 'primary'} onPress={onDone} />
      </Row>
    </>}
  </Card>;
}

export function SessionScreen({ route, navigation }: NativeStackScreenProps<Routes, 'Session'>) {
  useRevision();
  const sessionId = route.params.id;
  const session = getSession(sessionId);
  const [focus, setFocus] = useState(true);
  const [pick, setPick] = useState<SessionEntry | 'new' | null>(null);
  const [undo, setUndo] = useState<{ entry: string; result: SetResult }>();
  const [notice, setNotice] = useState('');
  const [editorRevision, setEditorRevision] = useState(0);
  const awake = session?.status === 'active' && settings().awake;
  useEffect(() => {
    if (!awake) return;
    void activateKeepAwakeAsync('gym-workout').catch(() => {});
    return () => { void deactivateKeepAwake('gym-workout'); };
  }, [awake]);
  if (!session) return <Page><Empty>Тренировка удалена.</Empty><Button label="Вернуться" onPress={navigation.goBack} /></Page>;
  const active = session.status === 'active';
  const finished = session.status === 'complete';
  const cursor = focus && active ? nextSet(session.entries) : undefined;
  const total = session.entries.reduce((n, entry) => n + entry.sets.length, 0);
  const done = completedSets(session);

  function action(fn: () => void) {
    try { fn(); setNotice(''); } catch { setNotice('Проверь введённые данные и состояние тренировки.'); }
  }

  function change(entry: SessionEntry, result: SetResult, reset = false) {
    action(() => { saveSet(sessionId, entry.id, result); if (reset) setEditorRevision(n => n + 1); });
  }

  function finish() {
    const complete = () => action(() => { changeSession(sessionId, 'complete'); void syncRestAlert(); });
    if (done < total) Alert.alert('Завершить тренировку?', `Осталось подходов: ${total - done}`, [{ text: 'Продолжить' }, { text: 'Завершить', onPress: complete }]);
    else complete();
  }

  return <View style={{ flex: 1 }}>{active && <Rest session={sessionId} />}<Page testID="session">
    <Heading title={session.title} subtitle={session.date} />
    <Row><Metric label="Подходы" value={`${done}/${total}`} /><Metric label="Тоннаж, кг" value={Math.round(sessionVolume(session))} />{finished && <Metric label="Минуты" value={Math.max(1, Math.round((session.finished! - session.started) / 60000))} />}</Row>
    {finished && <Card><Label size={19} weight="800">Тренировка завершена</Label><Label muted>Упражнения: {session.entries.filter(entry => entry.sets.some(set => set.done)).length}</Label>{session.entries.map(entry => {
      const previous = previousEntries(entry.exerciseId, sessionId, 1)[0];
      const volume = (item: SessionEntry) => item.sets.filter(set => set.done && set.kind !== 'warmup').reduce((value, set) => value + (set.weight ?? 0) * (set.reps ?? 0), 0);
      return previous && !isTimed(entry.mode) ? <Label key={entry.id} muted>{entry.name} · {Math.round(volume(entry) - volume(previous))} кг к прошлой сессии</Label> : null;
    })}</Card>}
    {!!notice && <Label>{notice}</Label>}
    {active && <Row><Button label={focus ? 'Показать список' : 'Фокус-режим'} onPress={() => setFocus(!focus)} /><Button label="Добавить упражнение" onPress={() => setPick('new')} />{undo && <Button label="Отменить последний подход" onPress={() => action(() => { saveSet(sessionId, undo.entry, undo.result); saveTimer(sessionId, 0); void syncRestAlert(); setUndo(undefined); })} />}</Row>}
    {!session.entries.length && <Empty>Выбери первое упражнение из каталога.</Empty>}
    {focus && active && done > 0 && !cursor && <Empty>Все подходы выполнены. Можно завершить тренировку.</Empty>}
    {session.entries.map((entry, index) => {
      if (focus && active && cursor?.exerciseId !== entry.id) return null;
      const previous = previousEntries(entry.exerciseId, sessionId, 1)[0];
      const advice = previous && suggestedLoad(previous);
      return <Card key={entry.id}>
        <Label size={21} weight="800">{entry.name}</Label><Label muted>{entry.target}{entry.superset ? ' · суперсет' : ''}{advice ? ` · ${advice.increase ? 'Можно попробовать' : 'Сохрани'} ${advice.weight} кг` : ''}</Label>
        {active && !focus && <Row><Button label="↑" disabled={index === 0} onPress={() => shiftEntry(session, index, -1)} /><Button label="↓" disabled={index >= session.entries.length - 1} onPress={() => shiftEntry(session, index, 1)} /><Button label="Заменить" onPress={() => setPick(entry)} /><Button label="+ Подход" onPress={() => addSet(entry.id)} />
          <Button label={entry.superset ? 'Убрать из суперсета' : 'Суперсет со следующим'} disabled={!entry.superset && !session.entries[index + 1]} onPress={() => { const group = id(); if (entry.superset) patchEntry(entry, { superset: null }); else { patchEntry(entry, { superset: group }); patchEntry(session.entries[index + 1], { superset: group }); } }} />
          <Button label="Удалить упражнение" kind="danger" onPress={() => Alert.alert('Удалить упражнение?', entry.name, [{ text: 'Отмена' }, { text: 'Удалить', onPress: () => removeEntry(entry.id) }])} /></Row>}
        {entry.sets.map((set, i) => !focus || !active || cursor?.set === i ? <SetEditor key={`${set.id}:${editorRevision}`} entry={entry} result={set} index={i} previous={previous?.sets[i]} editable={active}
          onChange={(update, refresh) => change(entry, update, refresh)}
          onRemove={() => removeSet(set.id)} onDone={() => action(() => {
            if (set.done) { saveSet(sessionId, entry.id, { ...set, done: false }); return; }
            const { previous: before } = saveSet(sessionId, entry.id, set, true);
            setUndo({ entry: entry.id, result: before });
            void syncRestAlert();
            if (settings().haptics) void Haptics.selectionAsync().catch(() => {});
          })} /> : null)}
      </Card>;
    })}
    {active ? <><Button label="Завершить тренировку" kind="primary" disabled={!done} onPress={finish} />
      <Button label="Отложить тренировку" onPress={() => action(() => { changeSession(sessionId, 'pause'); void syncRestAlert(); navigation.goBack(); })} />
      <Button label="Отменить тренировку" kind="danger" onPress={() => Alert.alert('Отменить тренировку?', 'Черновик будет удалён.', [{ text: 'Назад' }, { text: 'Отменить', style: 'destructive', onPress: () => { changeSession(sessionId, 'discard'); void syncRestAlert(); navigation.goBack(); } }])} />
    </> : <Button label="Возобновить тренировку" onPress={() => action(() => changeSession(sessionId, 'resume'))} />}
  </Page><Modal visible={!!pick} animationType="slide" onRequestClose={() => setPick(null)}>
    {!!pick && <ExercisePicker onClose={() => setPick(null)} choose={exercise => action(() => {
      const entry = defaultEntry(id(), exercise, settings().rest);
      if (pick === 'new') addEntry(sessionId, entry);
      else patchEntry(pick, { exerciseId: entry.exerciseId, name: entry.name, mode: entry.mode });
      setPick(null);
    })} />}
  </Modal></View>;
}
