import { useMemo, useState } from 'react';
import { FlatList, Image, Linking, Modal, Pressable, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { customExercises, favoriteExercises, saveExercise, toggleFavorite } from '../../data/diary';
import { id, useRevision } from '../../data/db';
import { previousEntries } from '../../data/workouts';
import { exercises, muscleGroups, type Exercise } from '../../domain/catalog';
import { Button, Card, Empty, Field, Heading, Label, Row, useTheme } from '../../ui/theme';

export function ExercisePicker({ choose, onClose }: { choose?: (item: Exercise) => void; onClose?: () => void }) {
  const revision = useRevision();
  const t = useTheme();
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('');
  const [equipment, setEquipment] = useState('');
  const [onlyFavorite, setOnlyFavorite] = useState(false);
  const [selected, setSelected] = useState<Exercise>();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [notes, setNotes] = useState('');
  const [filter, setFilter] = useState(false);
  const items = useMemo<Exercise[]>(() => [...customExercises(), ...exercises], [revision]);
  const favorites = favoriteExercises();
  const gears = useMemo(() => [...new Set(items.map(item => item.equipment))].sort(), [items]);
  const filtered = items.filter(item => (!query || `${item.name} ${item.english ?? ''}`.toLowerCase().includes(query.trim().toLowerCase())) && (!group || item.primary === group || item.secondary.includes(group)) && (!equipment || item.equipment === equipment) && (!onlyFavorite || favorites.has(item.id)));

  return <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={onClose ? ['top', 'bottom', 'left', 'right'] : ['bottom', 'left', 'right']}>
    <View style={{ padding: 16, gap: 8 }}>
      {onClose && <Button label="Закрыть каталог" onPress={onClose} />}
      <Heading title="Упражнения" />
      <Field label="Поиск" value={query} onChangeText={setQuery} />
      <Row><Button label="Фильтры" onPress={() => setFilter(!filter)} /><Button label={onlyFavorite ? 'Все' : 'Избранные'} onPress={() => setOnlyFavorite(!onlyFavorite)} /><Button label="Своё упражнение" onPress={() => setCreating(!creating)} /></Row>
      {filter && <><Row>{['', ...muscleGroups].map(m => <Button key={m} label={m || 'Все мышцы'} kind={m === group ? 'primary' : 'secondary'} onPress={() => setGroup(m)} />)}</Row><Field label="Оборудование (точное название)" value={equipment} onChangeText={setEquipment} placeholder={gears.slice(0, 3).join(' · ')} /></>}
      {creating && <Card><Field label="Название упражнения" value={name} onChangeText={setName} /><Field label="Описание" value={notes} onChangeText={setNotes} /><Button label="Добавить в библиотеку" kind="primary" disabled={!name.trim()} onPress={() => { saveExercise({ id: id(), name: name.trim(), notes, primary: group || 'Другие', secondary: [], equipment: equipment || '—', mode: 'strength' }); setCreating(false); setName(''); setNotes(''); }} /></Card>}
    </View>
    <FlatList data={filtered} keyboardShouldPersistTaps="handled" keyExtractor={item => item.id} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24, gap: 8 }} ListEmptyComponent={<Empty>Упражнений по этим фильтрам нет.</Empty>}
      renderItem={({ item }) => <Pressable accessibilityRole="button" onPress={() => choose ? choose(item) : setSelected(item)}><Card><Label weight="800">{item.name}</Label><Label size={12} muted>{item.primary} · {item.equipment}</Label></Card></Pressable>} />
    {!!selected && <Modal visible onRequestClose={() => setSelected(undefined)} animationType="slide">
      <SafeAreaView style={{ flex: 1, backgroundColor: t.bg, padding: 17, gap: 10 }}>
        <Button label="Вернуться" onPress={() => setSelected(undefined)} />
        <Heading title={selected.name} subtitle={[selected.primary, ...selected.secondary].join(' · ')} />
        <Button label={favorites.has(selected.id) ? 'Убрать из избранного' : 'В избранное'} onPress={() => toggleFavorite(selected.id)} />
        {!!selected.notes && <Label>{selected.notes}</Label>}
        {selected.images?.[0] && <Row>{selected.images.slice(0, 2).map(path => <Image key={path} accessibilityLabel="Положение тела" source={{ uri: `https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises/${path}` }} style={{ width: 125, height: 90, borderRadius: 8 }} resizeMode="contain" />)}</Row>}
        {!!selected.images?.length && <Button label="Источник фото и техника" onPress={() => void Linking.openURL('https://github.com/yuhonas/free-exercise-db')} />}
        <Label size={18} weight="800">Моя история</Label>
        <FlatList data={previousEntries(selected.id)} keyExtractor={item => item.id} ListEmptyComponent={<Empty>Заверши тренировку с этим упражнением, чтобы увидеть результаты.</Empty>}
          renderItem={({ item }) => <Card><Label>{item.date}</Label><Label muted>{item.sets.filter(set => set.done).map(set => set.seconds ? `${set.seconds} с` : `${set.weight ?? 0} × ${set.reps ?? 0}`).join(' · ')}</Label></Card>} />
      </SafeAreaView>
    </Modal>}
  </SafeAreaView>;
}
