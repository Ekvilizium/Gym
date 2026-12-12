import { useState } from 'react';
import { Alert, Modal } from 'react-native';
import { id, saveSettings, settings, useRevision } from '../../data/db';
import { copyPlan, plans, savePlan } from '../../data/workouts';
import { defaultEntry, exerciseId } from '../../domain/catalog';
import { modeOf } from '../../../../src/exerciseMode';
import templates from '../../domain/program-templates.json';
import type { Day, Entry, Plan } from '../../domain/model';
import { Button, Card, Empty, Field, Heading, Label, Page, Row } from '../../ui/theme';
import { ExercisePicker } from '../exercises/Exercises';

const weekdays = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
export function Programs() {
  useRevision();
  const [draft, setDraft] = useState<Plan | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [filter, setFilter] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const items = plans();
  const active = settings().activePlan;

  function fromTemplate(template: typeof templates[number]) {
    setDraft({ id: id(), name: template.name, archived: false, days: template.days.map(day => ({
      id: id(), name: day.name, weekday: ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'].findIndex(label => day.name.startsWith(label)),
      entries: day.ex.map(item => ({ id: id(), name: item.name, exerciseId: exerciseId(item.name), target: item.reps, mode: modeOf({ name: item.name, reps: item.reps }), count: item.sets, seconds: 30, rest: settings().rest, superset: null })),
    })) });
    setShowTemplates(false);
  }

  function updateDay(day: Day) { setDraft(plan => plan && ({ ...plan, days: plan.days.map(d => d.id === day.id ? day : d) })); }
  function updateEntry(day: Day, index: number, update: Partial<Entry>) { updateDay({ ...day, entries: day.entries.map((e, i) => i === index ? { ...e, ...update } : e) }); }
  function move(day: Day, index: number, step: number) {
    const entries = [...day.entries];
    [entries[index], entries[index + step]] = [entries[index + step], entries[index]];
    updateDay({ ...day, entries });
  }

  if (draft) return <Page><Heading title="Редактор программы" />
    <Field label="Название программы" value={draft.name} onChangeText={name => setDraft({ ...draft, name })} />
    {draft.days.map((day, i) => <Card key={day.id}>
      <Field label={`Тренировка ${i + 1}`} value={day.name} onChangeText={name => updateDay({ ...day, name })} />
      <Row>{weekdays.map((label, value) => <Button key={label} label={label} kind={day.weekday === value ? 'primary' : 'secondary'} onPress={() => updateDay({ ...day, weekday: day.weekday === value ? null : value })} />)}</Row>
      {day.entries.map((entry, j) => <Card key={entry.id}>
        <Label weight="800">{entry.name}</Label>
        <Row><Field label="Подходы" keyboardType="number-pad" value={String(entry.count)} onChangeText={v => updateEntry(day, j, { count: Number(v) || 0 })} />
          <Field label="Повторения" value={entry.target} onChangeText={target => updateEntry(day, j, { target })} />
          <Field label="Отдых, сек." keyboardType="number-pad" value={String(entry.rest)} onChangeText={v => updateEntry(day, j, { rest: Number(v) || 0 })} />
        </Row>
        {['time', 'cardio', 'interval'].includes(entry.mode) && <Field label="Время, сек." keyboardType="number-pad" value={String(entry.seconds)} onChangeText={v => updateEntry(day, j, { seconds: Number(v) || 0 })} />}
        <Row><Button label="↑" disabled={!j} onPress={() => move(day, j, -1)} /><Button label="↓" disabled={j === day.entries.length - 1} onPress={() => move(day, j, 1)} />
          <Button label={entry.superset ? 'Снять суперсет' : 'Суперсет'} disabled={!entry.superset && !day.entries[j + 1]} onPress={() => { const group = id(); updateDay({ ...day, entries: day.entries.map((e, n) => n === j || !entry.superset && n === j + 1 ? { ...e, superset: entry.superset ? null : group } : e) }); }} />
          <Button label="Удалить" onPress={() => updateDay({ ...day, entries: day.entries.filter(e => e.id !== entry.id) })} />
        </Row>
      </Card>)}
      <Button label="Добавить упражнение" onPress={() => setPick(day.id)} />
      <Button label="Удалить день" kind="danger" onPress={() => setDraft({ ...draft, days: draft.days.filter(d => d.id !== day.id) })} />
    </Card>)}
    <Button label="Добавить день" onPress={() => setDraft({ ...draft, days: [...draft.days, { id: id(), name: '', weekday: null, entries: [] }] })} />
    <Button label="Сохранить программу" kind="primary" disabled={!draft.name.trim() || !draft.days.length || draft.days.some(day => !day.name.trim() || !day.entries.length || day.entries.some(e => !Number.isInteger(e.count) || e.count < 1 || e.count > 30 || e.rest < 0 || e.rest > 3600 || e.seconds < 0 || e.seconds > 86400))} onPress={() => { savePlan(draft); setDraft(null); }} />
    <Button label="Выйти из редактора" onPress={() => Alert.alert('Выйти без сохранения?', '', [{ text: 'Остаться' }, { text: 'Выйти', onPress: () => setDraft(null) }])} />
    <Modal visible={!!pick} onRequestClose={() => setPick(null)} animationType="slide">{!!pick && <ExercisePicker onClose={() => setPick(null)} choose={exercise => { const day = draft.days.find(d => d.id === pick)!; updateDay({ ...day, entries: [...day.entries, defaultEntry(id(), exercise, settings().rest)] }); setPick(null); }} />}</Modal>
  </Page>;

  return <Page><Heading title="Программы" /><Row>
    <Button label="Создать программу" kind="primary" onPress={() => setDraft({ id: id(), name: '', archived: false, days: [{ id: id(), name: '', weekday: null, entries: [] }] })} />
    <Button label={showArchived ? 'Скрыть архив' : 'Архив'} onPress={() => setShowArchived(!showArchived)} />
    <Button label={showTemplates ? 'Скрыть каталог' : 'Готовые программы'} onPress={() => setShowTemplates(!showTemplates)} />
  </Row>
    {showTemplates && <><Field label="Поиск по каталогу программ" value={filter} onChangeText={setFilter} />{templates.filter(template => `${template.name} ${template.goal}`.toLowerCase().includes(filter.toLowerCase())).map(template => <Card key={template.name}>
      <Label weight="800">{template.name}</Label><Label muted>{template.level} · {template.days.length} дн. · {template.equipment}</Label><Button label="Открыть шаблон" onPress={() => fromTemplate(template)} />
    </Card>)}</>}
    {!items.length && <Empty>Создай первую программу.</Empty>}
    {items.filter(plan => !plan.archived || showArchived).map(plan => <Card key={plan.id}>
      <Label size={20} weight="800">{plan.name}</Label><Label muted>{plan.days.length} дней{active === plan.id ? ' · активна' : ''}</Label>
      <Row><Button label={expanded === plan.id ? 'Скрыть' : 'Посмотреть'} onPress={() => setExpanded(expanded === plan.id ? null : plan.id)} />
        <Button label="Копировать" onPress={() => setDraft(copyPlan(plan))} />
        {plan.id !== 'base' && <Button label="Редактировать" onPress={() => setDraft(plan)} />}
        {active !== plan.id && !plan.archived && <Button label="Выбрать" onPress={() => saveSettings({ activePlan: plan.id })} />}
        {plan.id !== 'base' && active !== plan.id && <Button label={plan.archived ? 'Восстановить' : 'В архив'} onPress={() => savePlan({ ...plan, archived: !plan.archived })} />}
      </Row>
      {expanded === plan.id && plan.days.map(day => <Card key={day.id}><Label weight="800">{day.name}</Label>{day.entries.map(e => <Label key={e.id} muted>{e.name} · {e.count} × {e.target}</Label>)}</Card>)}
    </Card>)}
  </Page>;
}
