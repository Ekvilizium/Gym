import { useState } from 'react';
import { Alert } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import { exportDiary, importDiary, safetyCopyFile } from '../../data/transfer';
import { localDate } from '../../domain/model';
import { parseTransfer, type Transfer } from '../../domain/import';
import { Button, Card, Heading, Label, Page, Row } from '../../ui/theme';

export function Backup() {
  const [pending, setPending] = useState<Transfer>();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function task(action: () => Promise<void>) {
    if (busy) return;
    setMessage('');
    setBusy(true);
    try { await action(); }
    catch { setMessage('Не удалось обработать файл. Проверь формат, свободное место и разрешения.'); }
    finally { setBusy(false); }
  }

  const choose = () => task(async () => {
    setPending(undefined);
    const { assets } = await DocumentPicker.getDocumentAsync({ type: ['application/json', 'text/plain', 'application/octet-stream'], copyToCacheDirectory: true });
    if (!assets?.[0]) return;
    const file = new File(assets[0].uri);
    if (file.size > 150 * 1024 * 1024) throw new Error('File too large');
    setPending(parseTransfer(await file.text()));
  });

  const importing = (replace: boolean) => task(async () => {
    if (!pending) return;
    await importDiary(pending, replace);
    setMessage('Импорт завершён.');
    setPending(undefined);
  });

  const sharing = (safety = false) => task(async () => {
    const file = safety ? safetyCopyFile() : new File(Paths.cache, `gym-${localDate()}.json`);
    if (!safety) file.write(JSON.stringify(await exportDiary()));
    if (!file.exists || !(await Sharing.isAvailableAsync())) throw new Error('Sharing unavailable');
    try { await Sharing.shareAsync(file.uri, { mimeType: 'application/json', dialogTitle: 'Копия дневника GYM' }); }
    finally { if (!safety && file.exists) file.delete(); }
  });

  return <Page><Heading title="Импорт и экспорт" />
    <Card><Label weight="800">Резервная копия</Label><Label muted>Экспорт включает фото и личные данные. Храни файл в безопасном месте.</Label><Button label="Экспортировать JSON" disabled={busy} onPress={() => void sharing()} />
      {safetyCopyFile().exists && <Button label="Копия до последней замены" disabled={busy} onPress={() => void sharing(true)} />}</Card>
    <Card><Label weight="800">Перенос из старой версии</Label><Label muted>Поддерживаются gym-v2, gym-product-v3, gym-full-v1 и отдельная копия фото.</Label><Button label="Выбрать файл" kind="primary" disabled={busy} onPress={() => void choose()} />
      {pending && <><Label>Программ: {pending.plans.length} · тренировок: {pending.sessions.length} · фото: {pending.photos.length}</Label><Label>Записей питания: {pending.meals.length} · замеров: {pending.measurements.length} · воды: {pending.water.length}</Label>
        <Row><Button label="Объединить" kind="primary" disabled={busy} onPress={() => void importing(false)} />
          {(pending.plans.length > 0 || pending.sessions.length > 0) && <Button label="Заменить данные" kind="danger" disabled={busy} onPress={() => Alert.alert('Заменить дневник?', 'Сначала будет создана копия текущих данных.', [{ text: 'Отмена' }, { text: 'Заменить', style: 'destructive', onPress: () => void importing(true) }])} />}
        </Row></>}
    </Card>
    {(busy || message) && <Label>{busy ? 'Работаем с файлом…' : message}</Label>}
  </Page>;
}
