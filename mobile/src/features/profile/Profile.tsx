import { useState } from 'react';
import { Alert, Image, Modal, Pressable, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { SafeAreaView } from 'react-native-safe-area-context';
import { id, profile, saveProfile, saveSettings, settings, useRevision } from '../../data/db';
import { measurements, photos, removeMeasurement, removePhoto, saveMeasurement, savePhoto } from '../../data/diary';
import { sessionHistory } from '../../data/workouts';
import { localDate, relativeDate } from '../../domain/model';
import { choosePhoto, optimizePhoto, photoFile } from '../../services/media';
import { requestAlerts, setWeeklyReminder, syncRestAlert } from '../../services/rest';
import type { Routes } from '../../ui/routes';
import { Button, Card, Empty, Field, Heading, Label, Metric, Page, Row, useTheme } from '../../ui/theme';
import { Chart } from '../progress/Progress';

export function Profile() {
  useRevision();
  const nav = useNavigation<NativeStackNavigationProp<Routes>>();
  const [editing, setEditing] = useState(false);
  const [alert, setAlert] = useState('');
  const person = profile();
  const recent = sessionHistory(relativeDate(-29), localDate());
  const setAvatar = async () => {
    try { const image = await choosePhoto(false); if (image) saveProfile({ avatar: (await optimizePhoto(image, 'avatar')).thumbnail }); }
    catch { setAlert('Не удалось сохранить аватар.'); }
  };
  return <Page testID="profile"><Heading title="Профиль" subtitle={person.name || 'Твой тренировочный дневник'} />
    <Card>{person.avatar && photoFile(person.avatar).exists ? <Image source={{ uri: photoFile(person.avatar).uri }} style={{ width: 66, height: 66, borderRadius: 33 }} /> : null}
      <Button label={editing ? 'Скрыть анкету' : 'Редактировать профиль'} onPress={() => setEditing(!editing)} />
      {editing && <>
        <Button label="Добавить аватар" onPress={() => void setAvatar()} />
        {!!alert && <Label>{alert}</Label>}
        {([{ key: 'name', label: 'Имя' }, { key: 'birthdate', label: 'Дата рождения (необязательно)' }, { key: 'goal', label: 'Тренировочная цель' }, { key: 'level', label: 'Уровень подготовки' }, { key: 'schedule', label: 'Удобное расписание' }] as const).map(({ key, label }) => <Field key={key} label={label} defaultValue={person[key]} onEndEditing={event => saveProfile({ [key]: event.nativeEvent.text.trim() })} />)}
        <Field label="Рост, см" keyboardType="decimal-pad" defaultValue={person.height?.toString() ?? ''} onEndEditing={event => { const value = Number(event.nativeEvent.text.replace(',', '.')); if (Number.isFinite(value)) saveProfile({ height: value > 0 ? value : null }); }} />
      </>}
    </Card>
    <Card><Label weight="800">Активность за 30 дней</Label><Metric label="Тренировок" value={recent.length} />{recent.length > 0 && <Label muted>{recent.length >= 12 ? '12 тренировок за месяц' : 'Первый шаг сделан'}</Label>}</Card>
    <Card><Button label="Вес и физические замеры" onPress={() => nav.navigate('Measurements')} /><Button label="Фотографии прогресса" onPress={() => nav.navigate('Photos')} /><Button label="Настройки" onPress={() => nav.navigate('Settings')} /><Button label="Импорт и экспорт" onPress={() => nav.navigate('Backup')} /><Button label="Аккаунт и облако" onPress={() => nav.navigate('Account')} /></Card>
  </Page>;
}

export function Measurements() {
  useRevision();
  const [kind, setKind] = useState('Вес');
  const [date, setDate] = useState(localDate);
  const [number, setNumber] = useState('');
  const list = measurements(kind);
  const value = Number(number.replace(',', '.'));
  const valid = Number.isFinite(value) && value > 0 && value < 1000 && /^\d{4}-\d{2}-\d{2}$/.test(date);
  const unit = kind === 'Вес' ? 'kg' : 'cm';
  const label = unit === 'kg' ? 'кг' : 'см';
  return <Page><Heading title="Замеры" />
    <Row>{['Вес', 'Талия', 'Грудь', 'Бёдра', 'Рука'].map(item => <Button key={item} label={item} kind={kind === item ? 'primary' : 'secondary'} onPress={() => setKind(item)} />)}</Row>
    <Card><Field label="Дата (ГГГГ-ММ-ДД)" value={date} onChangeText={setDate} /><Field label={`${kind}, ${label}`} keyboardType="decimal-pad" value={number} onChangeText={setNumber} /><Button label="Сохранить замер" kind="primary" disabled={!valid} onPress={() => { saveMeasurement({ id: list.find(item => item.date === date)?.id ?? id(), date, name: kind, value, unit }); setNumber(''); }} /></Card>
    <Card><Chart points={list.slice(0, 16).reverse().map(item => ({ label: item.date, value: item.value }))} unit={label} /></Card>
    {list.slice(0, 25).map(item => <Card key={item.id}><Row><Label>{item.date} · {item.value} {label}</Label><Button label="Удалить" kind="danger" onPress={() => Alert.alert('Удалить замер?', item.date, [{ text: 'Отмена' }, { text: 'Удалить', onPress: () => removeMeasurement(item.id) }])} /></Row></Card>)}
  </Page>;
}

export function Photos() {
  useRevision();
  const t = useTheme();
  const [date, setDate] = useState(localDate);
  const [message, setMessage] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [large, setLarge] = useState<string>();
  const [busy, setBusy] = useState(false);
  const items = photos();
  async function add(camera: boolean) {
    if (busy || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    setBusy(true);
    setMessage('');
    try { const image = await choosePhoto(camera); if (!image) return; const photoId = id(); const files = await optimizePhoto(image, photoId); savePhoto({ id: photoId, date, ...files, measurementId: measurements('Вес').find(item => item.date === date)?.id ?? null }); }
    catch { setMessage('Фото не добавлено. Проверь доступ к камере или галерее.'); }
    finally { setBusy(false); }
  }
  function forget(photo: (typeof items)[number]) {
    Alert.alert('Удалить фотографию?', photo.date, [{ text: 'Отмена' }, { text: 'Удалить', style: 'destructive', onPress: () => {
      try { for (const name of [photo.file, photo.thumbnail]) { const file = photoFile(name); if (file.exists) file.delete(); } removePhoto(photo.id); setSelected(items => items.filter(id => id !== photo.id)); }
      catch { setMessage('Не удалось удалить файл.'); }
    } }]);
  }
  return <Page><Heading title="Фото прогресса" subtitle="Фотографии хранятся на устройстве" />
    <Field label="Дата (ГГГГ-ММ-ДД)" value={date} onChangeText={setDate} /><Row><Button label="Снять фото" onPress={() => void add(true)} disabled={busy} /><Button label="Из галереи" onPress={() => void add(false)} disabled={busy} /></Row>
    {!!message && <Label>{message}</Label>}
    {selected.length === 2 && <Card><Label weight="800">Сравнение</Label><Row>{selected.map(id => { const item = items.find(photo => photo.id === id); return item ? <View key={id} style={{ flex: 1 }}><Image source={{ uri: photoFile(item.file).uri }} style={{ height: 230, width: '100%' }} resizeMode="contain" /><Label muted>{item.date}</Label></View> : null; })}</Row></Card>}
    {!items.length && <Empty>Добавь фото, чтобы отслеживать изменения и сравнивать даты.</Empty>}
    {items.map(item => <Card key={item.id}><Pressable accessibilityRole="button" onPress={() => setLarge(item.file)}><Image accessibilityLabel={`Фото за ${item.date}`} source={{ uri: photoFile(item.thumbnail).uri }} style={{ height: 180, width: '100%' }} resizeMode="contain" /></Pressable><Label muted>{item.date}</Label>
      <Row><Button label={selected.includes(item.id) ? 'Убрать из сравнения' : 'Сравнить'} onPress={() => setSelected(current => current.includes(item.id) ? current.filter(id => id !== item.id) : [...current.slice(-1), item.id])} /><Button label="Удалить" kind="danger" onPress={() => forget(item)} /></Row></Card>)}
    <Modal visible={!!large} onRequestClose={() => setLarge(undefined)}><SafeAreaView style={{ flex: 1, backgroundColor: t.bg }}><Button label="Закрыть" onPress={() => setLarge(undefined)} />{large && <Image source={{ uri: photoFile(large).uri }} style={{ flex: 1, width: '100%' }} resizeMode="contain" />}</SafeAreaView></Modal>
  </Page>;
}

export function Settings() {
  useRevision();
  const prefs = settings();
  const [notice, setNotice] = useState('');
  async function reminder(kind: 'training' | 'measurement', day: number | null, hour = prefs.reminderHour ?? 18) {
    try {
      if (await setWeeklyReminder(kind, day, hour)) saveSettings({ [kind === 'training' ? 'trainingReminder' : 'measurementReminder']: day ?? 0 });
      else setNotice('Разреши уведомления в системных настройках.');
    } catch { setNotice('Не удалось настроить напоминание.'); }
  }
  async function alerts() {
    try { const allowed = prefs.alerts ? false : await requestAlerts(); saveSettings({ alerts: allowed }); void syncRestAlert(); if (!allowed && !prefs.alerts) setNotice('Разреши уведомления в системных настройках.'); }
    catch { setNotice('Не удалось изменить разрешение.'); }
  }
  return <Page><Heading title="Настройки" />
    <Card><Label weight="800">Оформление</Label><Row>{(['system', 'light', 'dark'] as const).map(theme => <Button key={theme} label={{ system: 'Как в системе', light: 'Светлая', dark: 'Тёмная' }[theme]} kind={theme === prefs.theme ? 'primary' : 'secondary'} onPress={() => saveSettings({ theme })} />)}</Row></Card>
    <Card><Label weight="800">Единицы</Label><Row>{(['kg', 'lb'] as const).map(units => <Button key={units} label={units === 'kg' ? 'Килограммы' : 'Фунты в тренировке'} kind={units === prefs.units ? 'primary' : 'secondary'} onPress={() => saveSettings({ units })} />)}</Row></Card>
    <Card><Field label="Отдых по умолчанию, сек." defaultValue={String(prefs.rest)} keyboardType="number-pad" onEndEditing={event => { const v = Number(event.nativeEvent.text); if (Number.isInteger(v) && v >= 0 && v <= 3600) saveSettings({ rest: v }); }} />
      <Button label={prefs.alerts ? 'Отключить уведомления' : 'Включить уведомления об отдыхе'} onPress={() => void alerts()} />
      <Button label={prefs.sound ? 'Звук включён' : 'Звук выключен'} onPress={() => { saveSettings({ sound: !prefs.sound }); void syncRestAlert(); }} />
      <Button label={prefs.haptics ? 'Отключить тактильный отклик' : 'Включить тактильный отклик'} onPress={() => saveSettings({ haptics: !prefs.haptics })} />
      <Button label={prefs.awake ? 'Разрешить блокировку экрана' : 'Не блокировать экран на тренировке'} onPress={() => saveSettings({ awake: !prefs.awake })} />
      {!!notice && <Label muted>{notice}</Label>}
    </Card>
    <Card><Label weight="800">Еженедельные напоминания</Label>
      <Field label="Час, 0–23" defaultValue={String(prefs.reminderHour ?? 18)} keyboardType="number-pad" onEndEditing={event => {
        const hour = Number(event.nativeEvent.text);
        if (!Number.isInteger(hour) || hour < 0 || hour > 23) return;
        saveSettings({ reminderHour: hour });
        if (prefs.trainingReminder) void reminder('training', prefs.trainingReminder, hour);
        if (prefs.measurementReminder) void reminder('measurement', prefs.measurementReminder, hour);
      }} />
      {(['training', 'measurement'] as const).map(kind => <Card key={kind}><Label>{kind === 'training' ? 'Тренировка' : 'Замеры'}</Label>
        <Row>{['Нет', 'Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'].map((label, i) => <Button key={label} label={label}
          kind={i === ((kind === 'training' ? prefs.trainingReminder : prefs.measurementReminder) ?? 0) ? 'primary' : 'secondary'} onPress={() => void reminder(kind, i || null)} />)}</Row>
      </Card>)}
    </Card>
  </Page>;
}
