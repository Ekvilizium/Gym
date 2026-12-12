import { useState } from 'react';
import { Alert } from 'react-native';
import { id, saveSettings, settings, transaction, useRevision } from '../../data/db';
import { addWater, foods, meals, removeMeal, saveFood, saveMeal, water, writeMeal } from '../../data/diary';
import { localDate, relativeDate, type Food, type Meal, type Nutrients } from '../../domain/model';
import { Button, Card, Empty, Field, Heading, Label, Metric, Page, Row } from '../../ui/theme';

const labels = { calories: 'Калории', protein: 'Белки, г', fat: 'Жиры, г', carbs: 'Углеводы, г' };
const keys = Object.keys(labels) as (keyof Nutrients)[];
const empty: Nutrients = { calories: 0, protein: 0, fat: 0, carbs: 0 };
const groups = ['Завтрак', 'Обед', 'Ужин', 'Перекус'];

export function Nutrition() {
  useRevision();
  const [date, setDate] = useState(localDate);
  const [group, setGroup] = useState(groups[0]);
  const [form, setForm] = useState<Meal | null>(null);
  const [foodId, setFoodId] = useState<string>();
  const [goals, setGoals] = useState(false);
  const [library, setLibrary] = useState(false);
  const [message, setMessage] = useState('');
  const entries = meals(date);
  const products = foods().sort((a, b) => +b.favorite - +a.favorite || a.name.localeCompare(b.name));
  const prefs = settings();
  const current = entries.reduce((result, item) => { keys.forEach(key => result[key] += item[key]); return result; }, { ...empty });
  const dateOf = (offset: number) => relativeDate(offset, new Date(`${date}T12:00:00`));
  const create = (meal = group) => { setFoodId(undefined); setForm({ ...empty, id: id(), date, meal, name: '', grams: 100 }); };
  const editFood = (food: Food) => { setFoodId(food.id); setForm({ ...food, id: id(), date, meal: group, grams: food.serving }); };

  function save(asProduct: boolean) {
    if (!form || !form.name.trim() || form.grams <= 0 || keys.some(key => !Number.isFinite(form[key]) || form[key] < 0)) return;
    const product = products.find(item => item.id === foodId);
    saveMeal({ ...form, name: form.name.trim() });
    if (asProduct) saveFood({ id: product?.id ?? id(), favorite: product?.favorite ?? false, name: form.name.trim(), serving: form.grams, calories: form.calories, carbs: form.carbs, fat: form.fat, protein: form.protein });
    setGroup(form.meal);
    setForm(null);
    setMessage('Запись сохранена');
  }

  return <Page testID="nutrition"><Heading title="Питание" subtitle={date} />
    <Row><Button label="Предыдущий день" onPress={() => setDate(dateOf(-1))} /><Button label="Сегодня" onPress={() => setDate(localDate())} /><Button label="Следующий" onPress={() => setDate(dateOf(1))} /></Row>
    <Card><Row>{keys.map(key => <Metric key={key} label={labels[key]} value={`${Math.round(current[key])}${prefs[key] ? ` / ${prefs[key]}` : ''}`} />)}</Row>
      <Button label="Цели питания" onPress={() => setGoals(!goals)} />
      {goals && <Row>{[...keys, 'water' as const].map(key => <Field key={key} label={key === 'water' ? 'Вода, мл' : labels[key]} keyboardType="number-pad" defaultValue={prefs[key] ? String(prefs[key]) : ''} onEndEditing={e => { const value = Number(e.nativeEvent.text); if (Number.isFinite(value) && value >= 0) saveSettings({ [key]: value }); }} />)}</Row>}
    </Card>
    <Card><Metric label="Вода, мл" value={`${water(date)}${prefs.water ? ` / ${prefs.water}` : ''}`} /><Row>{[-250, 250, 500].map(v => <Button key={v} label={`${v > 0 ? '+' : '−'}${Math.abs(v)} мл`} onPress={() => addWater(date, v)} />)}</Row></Card>
    {form && <Card><Label weight="800">Запись · {form.meal}</Label><Field label="Название продукта" value={form.name} onChangeText={name => setForm({ ...form, name })} />
      <Field label="Порция, г" keyboardType="number-pad" value={form.grams ? String(form.grams) : ''} onChangeText={value => {
        const grams = Number(value) || 0;
        const product = products.find(item => item.id === foodId);
        const updated = { ...form, grams };
        if (product) keys.forEach(key => { updated[key] = Number((product[key] * grams / product.serving).toFixed(2)); });
        setForm(updated);
      }} />
      <Row>{keys.map(key => <Field key={key} label={labels[key]} keyboardType="decimal-pad" defaultValue={form[key] ? String(form[key]) : ''} onEndEditing={event => {
        const value = Number(event.nativeEvent.text.replace(',', '.'));
        if (value >= 0 && Number.isFinite(value)) setForm(current => current && ({ ...current, [key]: value }));
      }} />)}</Row>
      <Row><Button label="Сохранить приём" kind="primary" disabled={!form.name.trim() || !form.grams} onPress={() => save(false)} /><Button label="Сохранить и в базу" disabled={!form.name.trim() || !form.grams} onPress={() => save(true)} /><Button label="Закрыть" onPress={() => setForm(null)} /></Row>
    </Card>}
    {!!message && <Label muted>{message}</Label>}
    <Button label={library ? 'Скрыть базу продуктов' : 'Моя база продуктов'} onPress={() => setLibrary(!library)} />
    {library && (products.length ? products.map(product => <Card key={product.id}><Label>{product.name} · {product.serving} г</Label><Row><Button label="Использовать" onPress={() => editFood(product)} /><Button label={product.favorite ? 'Убрать из избранного' : 'В избранное'} onPress={() => saveFood({ ...product, favorite: !product.favorite })} /></Row></Card>) : <Empty>При добавлении продукта выбери «Сохранить и в базу».</Empty>)}
    {groups.map(meal => <Card key={meal}><Label size={19} weight="800">{meal}</Label>
      {entries.filter(item => item.meal === meal).map(item => <Row key={item.id}><Label>{item.name} · {item.grams} г · {item.calories} ккал</Label>
        <Button label="Править" onPress={() => { setFoodId(undefined); setForm(item); }} />
        <Button label="Удалить" kind="danger" onPress={() => Alert.alert('Удалить запись?', item.name, [{ text: 'Отмена' }, { text: 'Удалить', onPress: () => removeMeal(item.id) }])} />
      </Row>)}
      <Row><Button label="Добавить продукт" onPress={() => { setGroup(meal); create(meal); }} />
        <Button label="Как вчера" disabled={entries.some(item => item.meal === meal) || !meals(dateOf(-1)).some(item => item.meal === meal)} onPress={() => transaction(() => meals(dateOf(-1)).filter(item => item.meal === meal).forEach(item => writeMeal({ ...item, id: id(), date })))} />
      </Row>
    </Card>)}
  </Page>;
}
